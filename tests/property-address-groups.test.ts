import { expect, it } from "vitest";
import { groupPropertiesByAddress } from "@/lib/property-address-groups";

it("groups the same published address and locality while keeping each property's identity", () => {
  const properties = [
    { id: "a", address: "Storgatan  1", city: "Vadstena" },
    { id: "b", address: " storgatan 1 ", city: "VADSTENA" },
    { id: "c", address: "Storgatan 1", city: "Mjölby" },
    { id: "d", address: "Storgatan 1A", city: "Vadstena" },
    { id: "e", address: "", city: "Vadstena" },
    { id: "f", address: null, city: "Vadstena" },
  ];

  expect(groupPropertiesByAddress(properties).map((group) => group.properties.map(({ id }) => id)))
    .toEqual([["a", "b"], ["c"], ["d"], ["e"], ["f"]]);
});

it("FAD-126: equal-address records keep their own building years and names without merging identity",()=>{const a={id:"a",address:"Gatan 1",city:"Motala",name:"A",yearBuilt:1900};const b={...a,id:"b",name:"B",yearBuilt:1980};const groups=groupPropertiesByAddress([a,b]);expect(groups).toHaveLength(1);expect(groups[0].properties).toEqual([a,b]);});
