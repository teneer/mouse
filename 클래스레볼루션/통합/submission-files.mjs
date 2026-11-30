export async function uploadSubmission(
  api,
  file,
  session,
  actor,
  notify,
  transport = fetch,
) {
  const key = "drive-submit:" + session + ":" + actor;
  const fingerprint = JSON.stringify([
    file.name,
    file.size,
    file.lastModified,
    file.type,
  ]);
  let job;
  try {
    job = JSON.parse(sessionStorage.getItem(key));
  } catch {}
  const save = () => sessionStorage.setItem(key, JSON.stringify(job));
  if (!job || job.fingerprint !== fingerprint) {
    const start = await api("drive/start", {
      session,
      name: file.name,
      type: file.type || "application/octet-stream",
      bytes: file.size,
    });
    job = { ...start, fingerprint };
    save();
  }
  const finish = async () => {
    await api("drive/finish", { fileId: job.fileId });
    sessionStorage.removeItem(key);
  };
  if (job.complete) return finish();
  async function send(range, body) {
    return transport(job.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Range": range,
        "Content-Type": file.type || "application/octet-stream",
      },
      body,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
  }
  const probe = () => send("bytes */" + file.size, new Blob([]));
  function offset(r) {
    if (r.status === 200 || r.status === 201) return file.size;
    if (r.status === 404 || r.status === 410) {
      sessionStorage.removeItem(key);
      throw Error("업로드 세션이 만료되었습니다. 파일을 다시 선택해 주세요.");
    }
    if (r.status !== 308)
      throw Error(
        "Drive 업로드가 중단되었습니다. 같은 파일로 다시 시도하세요.",
      );
    const range = r.headers.get("Range");
    if (!range) return 0;
    const m = /^bytes=0-(\d+)$/.exec(range);
    if (!m) throw Error("Drive 업로드 범위를 확인할 수 없습니다.");
    return Number(m[1]) + 1;
  }
  let start = 0;
  if (job.started) {
    const response = await probe();
    if ([404, 410].includes(response.status)) {
      try {
        await finish();
        return;
      } catch {
        /* An expired session with no verified file must be restarted. */
      }
    }
    start = offset(response);
  }
  job.started = true;
  save();
  while (start < file.size) {
    const end = Math.min(file.size, start + 8 * 1024 * 1024);
    let response;
    try {
      response = await send(
        "bytes " + start + "-" + (end - 1) + "/" + file.size,
        file.slice(start, end),
      );
    } catch {
      response = await probe();
    }
    const next = offset(response);
    if (next <= start || next > file.size)
      throw Error(
        "업로드 진행을 확인할 수 없습니다. 같은 파일로 재시도하세요.",
      );
    start = next;
    notify("Drive 업로드 " + Math.round((100 * start) / file.size) + "%");
  }
  job.complete = true;
  save();
  await finish();
}
export function showDriveFile(info) {
  const dialog = document.createElement("dialog"),
    heading = document.createElement("h3"),
    frame = document.createElement("iframe");
  heading.textContent = info.name;
  frame.src = info.preview;
  frame.title = info.name;
  frame.style.cssText =
    "width:min(78vw,850px);height:58vh;border:0;display:block";
  dialog.append(heading, frame);
  for (const [text, url] of [
    ["Drive에서 열기", info.view],
    ["다운로드", info.download],
  ]) {
    const link = document.createElement("a");
    link.textContent = text;
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.marginRight = "1em";
    dialog.append(link);
  }
  const close = document.createElement("button");
  close.textContent = "닫기";
  close.onclick = () => dialog.close();
  dialog.append(close);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
