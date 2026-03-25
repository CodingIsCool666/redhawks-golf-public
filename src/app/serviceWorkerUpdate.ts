export async function reloadAfterServiceWorkerUpdate() {
  const serviceWorkers = navigator.serviceWorker;
  const registration = await serviceWorkers.getRegistration();
  const waiting = registration?.waiting;
  if (waiting) {
    const previous = serviceWorkers.controller;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error("The app update did not take control."));
      }, 12_000);

      function cleanup() {
        window.clearTimeout(timeout);
        serviceWorkers.removeEventListener("controllerchange", changed);
      }
      function changed() {
        if (
          !serviceWorkers.controller ||
          serviceWorkers.controller === previous
        )
          return;
        cleanup();
        resolve();
      }

      serviceWorkers.addEventListener("controllerchange", changed);
      try {
        waiting.postMessage({ type: "SKIP_WAITING" });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  } else if (!serviceWorkers.controller) {
    throw new Error("The app update is unavailable.");
  }
  window.location.reload();
}
