import { DEFAULT_SERVER, normaliseServer } from "./lib/core.js";

const $ = (id) => document.getElementById(id);
const saved = await chrome.storage.local.get(["server", "key"]);
$("server").value = saved.server ?? DEFAULT_SERVER;
$("key").value = saved.key ?? "";

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const server = normaliseServer($("server").value);
    // Local servers are covered by the manifest. Any other needs the user's permission.
    if (server.startsWith("https:") && !(await chrome.permissions.request({ origins: [`${server}/*`] }))) {
      throw new Error("Chrome needs your permission to contact this server.");
    }
    await chrome.storage.local.set({ server, key: $("key").value.trim() });
    $("server").value = server;
    $("status").className = "";
    $("status").textContent = "Saved.";
  } catch (error) {
    $("status").className = "error";
    $("status").textContent = error.message;
  }
});
