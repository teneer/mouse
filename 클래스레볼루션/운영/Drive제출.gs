const setupKey = "";
const setupFolder = "";
// 교사 소유 Apps Script. 스크립트 속성에 CLASSROOM_BRIDGE_KEY, DRIVE_FOLDER_ID를 지정한다.
function doPost(e) {
  function json(value) {
    return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
      ContentService.MimeType.JSON,
    );
  }
  try {
    const p = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty("CLASSROOM_BRIDGE_KEY") || setupKey;
    if (!key || p.key !== key) throw Error("Drive 연결 키를 확인하세요.");
    let folder = props.getProperty("DRIVE_FOLDER_ID");
    if (!folder && setupFolder && p.action === "checkFolder") {
      const lock=LockService.getScriptLock();
      lock.waitLock(15000);
      try {
        folder=props.getProperty("DRIVE_FOLDER_ID");
        if(!folder){
          folder=DriveApp.createFolder(setupFolder).getId();
          props.setProperty("DRIVE_FOLDER_ID",folder);
        }
      } finally {lock.releaseLock();}
    }
    if(!folder)throw Error("Drive 폴더 설정을 확인하세요.");
    const auth = { Authorization: "Bearer " + ScriptApp.getOAuthToken() };
    function call(url, options) {
      const result = UrlFetchApp.fetch(
        url,
        Object.assign({ headers: auth, muteHttpExceptions: true }, options),
      );
      if (result.getResponseCode() < 200 || result.getResponseCode() >= 300)
        throw Error("Drive 요청 실패 (" + result.getResponseCode() + ")");
      return result;
    }
    if (p.action === "checkFolder") {
      const info=JSON.parse(call("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(folder)+"?supportsAllDrives=true&fields=name,mimeType,trashed,capabilities(canAddChildren)").getContentText());
      if(info.trashed || info.mimeType!=="application/vnd.google-apps.folder" || !info.capabilities?.canAddChildren)throw Error("파일을 저장할 수 있는 폴더인지 확인하세요.");
      return json({ok:true,service:"lesson-drive",folder:info.name});
    }
    if (p.action === "begin") {
      const id = JSON.parse(
        call(
          "https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive",
        ).getContentText(),
      ).ids[0];
      const headers = Object.assign({}, auth, {
        "X-Upload-Content-Type": p.type,
        "X-Upload-Content-Length": String(p.bytes),
      });
      if (p.origin) headers.Origin = p.origin;
      const res = call(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
        {
          method: "post",
          contentType: "application/json",
          headers: headers,
          payload: JSON.stringify({
            id: id,
            name: p.name,
            parents: [folder],
            mimeType: p.type,
            appProperties: { submission: p.id },
          }),
        },
      );
      const fields = res.getAllHeaders(),
        location = Object.keys(fields).find(
          (k) => k.toLowerCase() === "location",
        );
      if (!location) throw Error("업로드 세션을 열 수 없습니다.");
      return json({ ok: true, driveId: id, uploadUrl: fields[location] });
    }
    if (p.action === "inspect") {
      const info = JSON.parse(
        call(
          "https://www.googleapis.com/drive/v3/files/" +
            encodeURIComponent(p.driveId) +
            "?supportsAllDrives=true&fields=id,name,size,mimeType,parents,trashed,appProperties",
        ).getContentText(),
      );
      if (
        info.trashed ||
        !info.parents.includes(folder) ||
        info.appProperties?.submission !== p.id
      )
        throw Error("제출 파일을 확인할 수 없습니다.");
      return json({
        ok: true,
        driveId: info.id,
        bytes: Number(info.size),
        type: info.mimeType,
      });
    }
    throw Error("지원하지 않는 요청입니다.");
  } catch (error) {
    return json({ ok: false, error: error.message });
  }
}
// 배포 전 편집기에서 한 번 실행해 소유자가 Drive 및 외부 요청 권한을 승인한다.
function authorizeTeacherDrive() {
  const id =
    PropertiesService.getScriptProperties().getProperty("DRIVE_FOLDER_ID");
  DriveApp.getFolderById(id).getName();
}
