const projectPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
export function decodeAccess(token) {
  if (!token?.startsWith("FB1.")) return null;
  const [version, project, region, room, key, ...extra] = token.split(".");
  if (
    extra.length ||
    !projectPattern.test(project) ||
    !/^[a-z]+-[a-z]+[0-9]+$/.test(region) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(room) ||
    !/^[a-f0-9]{48}$/.test(key)
  )
    throw Error("Firebase 접속 링크 형식 오류");
  return {
    project,
    region,
    room,
    key,
    base: "https://" + region + "-" + project + ".cloudfunctions.net/classroom",
  };
}
export function serviceUrl(token, path) {
  return (decodeAccess(token)?.base || "") + "/api/" + path;
}
