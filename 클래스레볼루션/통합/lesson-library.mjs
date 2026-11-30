export async function chooseLibraryFile(api, field) {
  const { items } = await api("library");
  if (!items.length)
    throw Error(
      "PC의 클래스레볼루션/수업자료/학급ID 폴더에 수업 파일을 넣으세요.",
    );
  const options = items.filter((i) =>
    field === "pack"
      ? i.type === "application/json"
      : field === "audio"
        ? i.type.startsWith("audio/")
        : field === "character"
          ? i.type.startsWith("image/")
          : i.type.startsWith("image/") ||
            i.type.startsWith("video/") ||
            i.type === "application/pdf",
  );
  if (!options.length) throw Error("이 용도에 맞는 PC 파일이 없습니다.");
  const choice = await new Promise((done) => {
    const dialog = document.createElement("dialog"),
      form = document.createElement("form"),
      list = document.createElement("select");
    form.method = "dialog";
    list.setAttribute("aria-label", "교사용 PC 파일");
    for (const item of options) list.add(new Option(item.name, item.name));
    form.append(list);
    for (const [value, text] of [
      ["ok", "불러오기"],
      ["cancel", "취소"],
    ]) {
      const b = document.createElement("button");
      b.value = value;
      b.textContent = text;
      form.append(b);
    }
    dialog.append(form);
    document.body.append(dialog);
    dialog.onclose = () => {
      done(dialog.returnValue === "ok" ? list.value : null);
      dialog.remove();
    };
    dialog.showModal();
  });
  if (!choice) return;
  const files = new Map(items.map((i) => [i.name, i])),
    cache = new Map();
  async function url(name) {
    if (!files.has(name)) throw Error("자료를 찾을 수 없습니다: " + name);
    if (!cache.has(name))
      cache.set(name, (await api("library/link", { name })).url);
    return cache.get(name);
  }
  if (field !== "pack")
    return { url: await url(choice), type: files.get(choice).type };
  const response = await fetch(await url(choice), { credentials: "omit" });
  if (!response.ok) throw Error("PC에서 수업 패키지를 읽을 수 없습니다.");
  const pack = await response.json();
  if (
    !Array.isArray(pack.scenes) ||
    pack.scenes.length < 1 ||
    pack.scenes.length > 200
  )
    throw Error("장면 목록 형식을 확인하세요.");
  const base = choice.split("/").slice(0, -1);
  async function asset(v) {
    if (!v || /^https?:\/\//i.test(v)) return v;
    const parts = [...base];
    for (const part of String(v).split("/")) {
      if (part === "..") {
        if (!parts.length) throw Error("수업 폴더 밖의 파일입니다.");
        parts.pop();
      } else if (part && part !== ".") parts.push(part);
    }
    return url(parts.join("/"));
  }
  for (const s of pack.scenes) {
    for (const k of ["media", "audio", "character"])
      if (s[k]) s[k] = await asset(s[k]);
    for (const c of s.cast || []) {
      if (c.audio) c.audio = await asset(c.audio);
      if (c.poses) c.poses = await Promise.all(c.poses.map(asset));
    }
  }
  await api("action", {
    op: "lessonImport",
    p: { scenes: pack.scenes },
    request: crypto.randomUUID(),
  });
  return { imported: pack.scenes.length };
}
