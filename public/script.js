let deferredPrompt = null;

const installButton =
  document.getElementById("install-btn");

// INSTALL PROMPT
console.log("VOH AI script loaded");

window.addEventListener(
  "beforeinstallprompt",
  (e) => {

    console.log("beforeinstallprompt fired");

    e.preventDefault();

    deferredPrompt = e;

    console.log(
      "VOH AI install prompt available"
    );

    if (installButton) {

      installButton.style.display = "flex";

      installButton.innerText =
        "Install VOH AI";

      installButton.onclick =
        async () => {

          if (!deferredPrompt) {

            alert(
              "Install not available yet"
            );

            return;
          }

          deferredPrompt.prompt();

          const choiceResult =
            await deferredPrompt.userChoice;

          console.log(
            choiceResult.outcome
          );

          deferredPrompt = null;
        };
    }
  }
);

// INSTALL FUNCTION
async function installVOHAI() {
  if (!deferredPrompt) {
    alert(
      "VOH AI install is not available yet."
    );

    return;
  }

  deferredPrompt.prompt();

  const choiceResult =
    await deferredPrompt.userChoice;

  if (choiceResult.outcome === "accepted") {
    console.log(
      "VOH AI installed successfully"
    );
  } else {
    console.log(
      "User cancelled installation"
    );
  }

  deferredPrompt = null;

  if (installButton) {
    installButton.style.display = "none";
  }
}

// APP INSTALLED
window.addEventListener(
  "appinstalled",
  () => {
    console.log("VOH AI installed");

    if (installButton) {
      installButton.style.display = "none";
    }
  }
);

// ONLINE / OFFLINE DETECTION
function updateConnectionStatus() {
  if (navigator.onLine) {
    console.log("VOH AI Online");
  } else {
    console.log("VOH AI Offline");
  }
}

window.addEventListener(
  "online",
  updateConnectionStatus
);

window.addEventListener(
  "offline",
  updateConnectionStatus
);

// SERVICE WORKER REGISTRATION
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js")
      .then((registration) => {
        console.log(
          "VOH AI Service Worker Registered",
          registration
        );
      })
      .catch((error) => {
        console.log(
          "Service Worker Registration Failed",
          error
        );
      });
  });
}

// STARTUP EFFECT
window.addEventListener("load", () => {
  console.log("VOH AI Initialized");
});

