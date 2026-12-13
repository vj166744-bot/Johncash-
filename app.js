const video = document.querySelector("#video");
const videoEmpty = document.querySelector("#videoEmpty");
const goLiveButton = document.querySelector("#goLiveButton");
const micButton = document.querySelector("#micButton");
const cameraButton = document.querySelector("#cameraButton");
const liveStatus = document.querySelector("#liveStatus");
const statusText = document.querySelector("#statusText");
const chatForm = document.querySelector("#chatForm");
const chatInput = document.querySelector("#chatInput");
const messages = document.querySelector("#messages");
const onlineCount = document.querySelector("#onlineCount");
const viewerCount = document.querySelector("#viewerCount");

const clientId = crypto.randomUUID();
const channel = new BroadcastChannel("johncash-live");
const peers = new Map();
let localStream = null;
let isLive = false;
let isWatching = false;
let streamAvailable = false;
let viewers = 1;

function addMessage(text, author = "Guest", mine = false) {
  const message = document.createElement("div");
  message.className = `message${mine ? " mine" : ""}`;

  const name = document.createElement("strong");
  name.textContent = author;
  message.append(name, document.createTextNode(text));
  messages.append(message);
  messages.scrollTop = messages.scrollHeight;
}

function setLiveState(live) {
  isLive = live;
  liveStatus.classList.toggle("live", live);
  statusText.textContent = live ? "Live" : "Offline";
  goLiveButton.textContent = live ? "End stream" : "Go live";
  goLiveButton.classList.toggle("active", live);
  videoEmpty.classList.toggle("hidden", live);
}

async function ensureMedia() {
  if (localStream) return localStream;

  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true }
    });
    video.srcObject = localStream;
    videoEmpty.classList.add("hidden");
    return localStream;
  } catch (error) {
    addMessage("Camera or microphone access was denied.", "System");
    throw error;
  }
}

function createPeer(id) {
  if (peers.has(id)) return peers.get(id);

  const peer = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });
  peers.set(id, peer);

  peer.onicecandidate = ({ candidate }) => {
    if (candidate) {
      channel.postMessage({ type: "ice", from: clientId, to: id, candidate });
    }
  };

  peer.ontrack = ({ streams }) => {
    video.srcObject = streams[0];
    videoEmpty.classList.add("hidden");
  };

  return peer;
}

async function offerViewer(viewerId) {
  if (!localStream || !isLive) return;
  const peer = createPeer(viewerId);
  localStream.getTracks().forEach((track) => peer.addTrack(track, localStream));
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  channel.postMessage({ type: "offer", from: clientId, to: viewerId, offer });
}

async function handleOffer(message) {
  const peer = createPeer(message.from);
  await peer.setRemoteDescription(message.offer);
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  channel.postMessage({ type: "answer", from: clientId, to: message.from, answer });
  setLiveState(false);
  statusText.textContent = "Watching live";
  liveStatus.classList.add("live");
  isWatching = true;
  streamAvailable = true;
  goLiveButton.textContent = "Leave stream";
  goLiveButton.classList.add("active");
  viewerCount.textContent = "1 viewer";
}

channel.onmessage = async ({ data }) => {
  if (data.from === clientId) return;

  if (data.type === "chat") {
    addMessage(data.text, data.author);
  } else if (data.type === "hello") {
    channel.postMessage({ type: "presence", from: clientId });
    if (isLive) {
      channel.postMessage({ type: "stream-started", from: clientId });
    }
  } else if (data.type === "stream-started") {
    streamAvailable = true;
    if (!isLive && !isWatching) {
      statusText.textContent = "Stream available";
      goLiveButton.textContent = "Join stream";
    }
  } else if (data.type === "join" && isLive) {
    await offerViewer(data.from);
  } else if (data.type === "presence") {
    viewers += 1;
    viewerCount.textContent = `${viewers} ${viewers === 1 ? "viewer" : "viewers"}`;
    onlineCount.textContent = `${viewers} online`;
  } else if (data.type === "leave") {
    viewers = Math.max(1, viewers - 1);
    viewerCount.textContent = `${viewers} ${viewers === 1 ? "viewer" : "viewers"}`;
    onlineCount.textContent = `${viewers} online`;
  } else if (data.type === "offer" && data.to === clientId) {
    await handleOffer(data);
  } else if (data.type === "answer" && data.to === clientId) {
    await peers.get(data.from)?.setRemoteDescription(data.answer);
  } else if (data.type === "ice" && data.to === clientId) {
    await peers.get(data.from)?.addIceCandidate(data.candidate);
  } else if (data.type === "stream-ended") {
    setLiveState(false);
    if (video.srcObject) video.srcObject = null;
    streamAvailable = false;
    isWatching = false;
    viewers = 1;
    viewerCount.textContent = "1 viewer";
  }
};

goLiveButton.addEventListener("click", async () => {
  if (isWatching) {
    peers.forEach((peer) => peer.close());
    peers.clear();
    video.srcObject = null;
    isWatching = false;
    streamAvailable = false;
    setLiveState(false);
    statusText.textContent = "Offline";
    goLiveButton.textContent = "Go live";
    return;
  }

  if (streamAvailable && !localStream) {
    channel.postMessage({ type: "join", from: clientId });
    return;
  }

  if (isLive) {
    if (localStream) {
      channel.postMessage({ type: "stream-ended", from: clientId });
      localStream.getTracks().forEach((track) => track.stop());
      localStream = null;
      video.srcObject = null;
    }
    setLiveState(false);
    return;
  }

  try {
    await ensureMedia();
    setLiveState(true);
    streamAvailable = true;
    channel.postMessage({ type: "stream-started", from: clientId });
    channel.postMessage({ type: "join", from: clientId });
  } catch {
    setLiveState(false);
  }
});

micButton.addEventListener("click", () => {
  if (!localStream) return;
  localStream.getAudioTracks().forEach((track) => {
    track.enabled = !track.enabled;
  });
  micButton.classList.toggle("off", !localStream.getAudioTracks()[0]?.enabled);
});

cameraButton.addEventListener("click", () => {
  if (!localStream) return;
  localStream.getVideoTracks().forEach((track) => {
    track.enabled = !track.enabled;
  });
  cameraButton.classList.toggle("off", !localStream.getVideoTracks()[0]?.enabled);
});

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  addMessage(text, "You", true);
  channel.postMessage({ type: "chat", from: clientId, author: "Guest", text });
  chatInput.value = "";
});

channel.postMessage({ type: "hello", from: clientId });
window.addEventListener("beforeunload", () => {
  channel.postMessage({ type: "leave", from: clientId });
  localStream?.getTracks().forEach((track) => track.stop());
  channel.close();
});
