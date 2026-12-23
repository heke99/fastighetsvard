type Refresh = () => void;

let timer: ReturnType<typeof setTimeout> | undefined;
let channel: BroadcastChannel | undefined;
let subscribers = 0;
let dirty = false;

// Keep the server-rendered favorites collection, pagination and back stack
// consistent. All cards in a tab share one refresh for a burst of writes.
function schedule(refresh: Refresh) {
  dirty = true;
  clearTimeout(timer);
  if (document.visibilityState === "visible") {
    timer = setTimeout(() => {
      dirty = false;
      refresh();
    }, 200);
  }
}

export function favoriteChanged(refresh: Refresh) {
  schedule(refresh);
  // Only an invalidation, never an account, listing or favorite value.
  channel?.postMessage("changed");
}

export function watchFavorites(refresh: Refresh) {
  function visible() {
    if (dirty) schedule(refresh);
  }
  if (++subscribers === 1) {
    document.addEventListener("visibilitychange", visible);
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("faddebo-favorites");
      channel.onmessage = () => schedule(refresh);
    }
    visible();
    cleanup = () => {
      document.removeEventListener("visibilitychange", visible);
      channel?.close();
      channel = undefined;
    };
  }
  return () => {
    if (--subscribers === 0) cleanup();
  };
}

let cleanup = () => {};
