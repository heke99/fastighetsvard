import { expect, it, vi } from "vitest";
import { createFavoriteUpdates, favoriteResponseMatches } from "@/lib/favorite-updates";

it("FAD-162: same-listing cards share the pending lock and authoritative result", () => {
  const bus = createFavoriteUpdates();
  const first = vi.fn(), second = vi.fn(), unrelated = vi.fn();
  const unsubscribe = bus.subscribe("listing", first);
  bus.subscribe("listing", second);
  bus.subscribe("other", unrelated);
  expect(bus.begin("listing")).toBe(true);
  expect(bus.begin("listing")).toBe(false);
  bus.resolve("listing",true);
  bus.end("listing");
  expect(first.mock.calls).toEqual(second.mock.calls);
  expect(first).toHaveBeenLastCalledWith({pending:false,favorite:true});
  expect(unrelated).toHaveBeenCalledOnce();
  unsubscribe();
  expect(bus.begin("listing")).toBe(true);
  bus.resolve("listing",false); bus.end("listing");
  expect(second).toHaveBeenLastCalledWith({pending:false,favorite:false});
  expect(first).toHaveBeenCalledTimes(4);
});
it("FAD-162: late cards see an active receipt but fresh mounts do not inherit stale completed state", () => {
  const bus = createFavoriteUpdates();
  const late = vi.fn(), fresh = vi.fn();
  bus.begin("listing"); bus.resolve("listing",true);
  const unsubscribe = bus.subscribe("listing",late);
  expect(late).toHaveBeenCalledWith({pending:true,favorite:true});
  bus.end("listing"); unsubscribe();
  bus.subscribe("listing",fresh);
  expect(fresh).toHaveBeenCalledWith({pending:false});
});
it("FAD-162: failed operation releases all same-listing cards without inventing success", () => {
  const bus = createFavoriteUpdates(); const listener = vi.fn();
  bus.subscribe("listing",listener); bus.begin("listing"); bus.end("listing");
  expect(listener).toHaveBeenLastCalledWith({pending:false});
  expect(bus.begin("listing")).toBe(true);
});

it("FAD-021: errors propagate to all visible cards, then a later retry can succeed",()=>{const bus=createFavoriteUpdates();const a=vi.fn(),b=vi.fn();bus.subscribe("same",a);bus.subscribe("same",b);bus.begin("same");bus.fail("same","network failure");bus.end("same");expect(a).toHaveBeenLastCalledWith({pending:false,error:"network failure"});expect(b.mock.calls).toEqual(a.mock.calls);expect(bus.begin("same")).toBe(true);bus.resolve("same",true);bus.end("same");expect(b).toHaveBeenLastCalledWith({pending:false,favorite:true});});

it("FAD162: late redundant cleanup cannot remove a new subscription",()=>{
  const bus=createFavoriteUpdates();
  const old=vi.fn(),current=vi.fn();
  const unsubscribe=bus.subscribe("listing",old);
  unsubscribe();
  bus.subscribe("listing",current);
  unsubscribe();
  bus.begin("listing");bus.resolve("listing",true);bus.end("listing");
  expect(current).toHaveBeenLastCalledWith({pending:false,favorite:true});
});
it("FAD021: contradictory or malformed set response is not a success",()=>{
  expect(favoriteResponseMatches({favorite:true},true)).toBe(true);
  expect(favoriteResponseMatches({favorite:false},false)).toBe(true);
  for(const response of [null,{}, {favorite:false},{favorite:"true"}]) expect(favoriteResponseMatches(response,true)).toBe(false);
});
