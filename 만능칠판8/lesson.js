const token =
  location.hash.slice(1) || sessionStorage.getItem("board-lesson-access");
const frame = document.querySelector("#scoreFrame");
const layer = document.createElement("section");
layer.id = "lesson-layer";
layer.hidden = true;
layer.innerHTML =
  '<div class="lesson-copy"><small>온라인 교생쌤</small><h2></h2><p></p></div><img class="material" alt="학습자료" hidden><video class="material" controls hidden></video><iframe sandbox="" referrerpolicy="no-referrer" class="material" title="PDF 학습자료" hidden></iframe><img class="character" alt="수업 캐릭터" hidden>';
document.body.append(layer);
const material = layer.querySelector("img.material");
material.style.display = "none";
material.onload = () =>
  window.dispatchEvent(new Event("lesson-material-change"));
let last = "",
  lastVideo = "",
  lastAudio = "";
const audio = new Audio();
if (token) {
  sessionStorage.setItem("board-lesson-access", token);
  history.replaceState(null, "", location.pathname);
  if (frame) frame.src = "./lesson-score.html";
  const sync = async () => {
    try {
      const res = await fetch("/api/state", {
        headers: { Authorization: "Bearer " + token },
      });
      if (!res.ok) throw Error();
      const { actor, state: s } = await res.json();
      if (actor !== "board") throw Error();
      const signature = JSON.stringify([
        s.scene,
        s.paused,
        s.groups,
        s.eggs,
        s.video,
        s.cue,
      ]);
      if (signature === last) return;
      const scene = s.scene;
      layer.hidden = !scene;
      if (!scene) {
        material.hidden = true;
        layer.querySelector("iframe.youtube")?.remove();
        audio.pause();
        lastAudio = "";
        layer.querySelector("video").pause();
      }
      window.dispatchEvent(new Event("lesson-material-change"));
      if (scene) {
        layer.querySelector("small").textContent = s.paused
          ? "교사 개입 중"
          : "온라인 교생쌤";
        layer.querySelector("h2").textContent = scene.title;
        const cue = s.cue?.scene === scene.id ? s.cue : null;
        layer.querySelector("p").textContent = cue
          ? cue.name + " · " + cue.line
          : scene.text;
        for (const [css, url] of [
          ["img.material", scene.mediaType === "image" ? scene.media : ""],
          ["video.material", scene.mediaType === "video" ? scene.media : ""],
          ["iframe.material", scene.mediaType === "pdf" ? scene.media : ""],
          [".character", cue?.pose || scene.character],
        ]) {
          const img = layer.querySelector(css);
          img.hidden = !url;
          if (url && img.getAttribute("src") !== url) img.src = url;
          else if (!url) img.removeAttribute("src");
          if (img.tagName === "VIDEO" && s.paused) img.pause();
        }
        const video = layer.querySelector("video");
        if (scene.mediaType === "video") {
          video.onloadedmetadata = () => {
            video.currentTime = scene.startSec || 0;
          };
          video.ontimeupdate = () => {
            if (scene.endSec && video.currentTime >= scene.endSec)
              video.pause();
          };
        }
        let yt = layer.querySelector("iframe.youtube");
        if (scene.mediaType === "youtube") {
          if (!yt) {
            yt = document.createElement("iframe");
            yt.className = "youtube material";
            yt.title = "유튜브 수업 영상";
            yt.allow = "autoplay; fullscreen";
            layer.append(yt);
          }
          const u = new URL(scene.media),
            key =
              u.hostname === "youtu.be"
                ? u.pathname.slice(1)
                : u.searchParams.get("v") || u.pathname.split("/embed/")[1];
          const source =
            "https://www.youtube.com/embed/" +
            key +
            "?enablejsapi=1&origin=" +
            encodeURIComponent(location.origin) +
            "&start=" +
            scene.startSec +
            (scene.endSec ? "&end=" + scene.endSec : "");
          if (yt.getAttribute("src") !== source) yt.src = source;
          if (s.paused)
            yt.contentWindow?.postMessage(
              JSON.stringify({
                event: "command",
                func: "pauseVideo",
                args: [],
              }),
              "https://www.youtube.com",
            );
        } else yt?.remove();
        if (
          s.video?.id &&
          s.video.id !== lastVideo &&
          s.video.scene === scene.id
        ) {
          lastVideo = s.video.id;
          if (scene.mediaType === "youtube")
            yt.contentWindow?.postMessage(
              JSON.stringify({
                event: "command",
                func: {
                  play: "playVideo",
                  pause: "pauseVideo",
                  seek: "seekTo",
                }[s.video.command],
                args: s.video.command === "seek" ? [s.video.time, true] : [],
              }),
              "https://www.youtube.com",
            );
          if (s.video.command === "play") video.play().catch(() => {});
          if (s.video.command === "pause") video.pause();
          if (s.video.command === "seek") video.currentTime = s.video.time;
        }
        const line = cue?.audio || scene.audio,
          ref = cue?.id || scene.id;
        if (line && !s.paused && lastAudio !== ref) {
          audio.src = line;
          audio.play().catch(() => {});
          lastAudio = ref;
        }
        if (s.paused) audio.pause();
        const char = layer.querySelector(".character");
        char.style.left = scene.x + "%";
        char.style.top = scene.y + "%";
        char.style.width = scene.size + "%";
      }
      window.dispatchEvent(new Event("lesson-material-change"));
      const doc = frame?.contentDocument,
        box = doc?.querySelector("#values");
      if (box) {
        box.replaceChildren();
        for (const row of [
          { name: "학급 황금알", score: s.eggs },
          ...s.groups,
        ]) {
          const p = doc.createElement("p");
          p.textContent = row.name + " · " + row.score;
          box.append(p);
        }
        last = signature;
      }
    } catch {
      last = "";
      layer.hidden = true;
      const box = frame?.contentDocument?.querySelector("#values");
      if (box) box.textContent = "교실 PC 연결 대기";
    }
  };
  sync();
  setInterval(sync, 1200);
}
