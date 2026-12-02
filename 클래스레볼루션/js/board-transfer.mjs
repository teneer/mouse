const transferKey = 'assignmentTransfer';

function openBlockedBoard(url) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'cr-login';
    dialog.setAttribute('aria-label', '만능칠판8 열기');
    dialog.innerHTML = '<form method="dialog"><h2>만능칠판8 열기</h2><p>새 창이 차단되었습니다. 이 사이트의 팝업을 허용한 후 다시 열어 주세요.</p><button class="cr-primary" type="button">다시 열기</button><button>취소</button></form>';
    let board = null;
    dialog.querySelector('[type=button]').onclick = () => {
      board = window.open(url, '_blank');
      if (board) dialog.close();
    };
    dialog.onclose = () => {dialog.remove(); resolve(board);};
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function imageFile(item, signal) {
  for (const source of new Set([item.dataUrl, item.thumbnailUrl].filter(Boolean))) {
    const url = new URL(source, location.href);
    if (!['https:', 'http:', 'data:', 'blob:'].includes(url.protocol)) continue;
    try {
      const response = await fetch(url, {signal});
      if (!response.ok) continue;
      const blob = await response.blob();
      if (blob.type.startsWith('image/') && blob.size) {
        return new File([blob], item.name, {type: blob.type});
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  throw Error(item.name + ' 이미지를 읽지 못했습니다. Drive 파일은 다운로드한 뒤 칠판의 이미지·PDF에서 열 수 있습니다.');
}

export async function transferToBoard(prepare, boardKey) {
  const id = crypto.randomUUID();
  const url = new URL('../만능칠판8/index.html', location.href);
  url.searchParams.set(transferKey, id);
  if (boardKey) url.hash = 'score=' + boardKey;
  let board = window.open(url, '_blank');
  if (!board) board = await openBlockedBoard(url);
  if (!board) return 0;

  const controller = new AbortController();
  const channel = new MessageChannel();
  const {signal} = controller;
  const timeout = setTimeout(() => controller.abort(Error('칠판 응답 시간이 지났습니다. 칠판에서 추가 여부를 확인하세요.')), 180000);
  const closed = setInterval(() => {if (board.closed) controller.abort(Error('칠판 창이 닫혔습니다.'));}, 500);
  const ready = new Promise(resolve => {
    window.addEventListener('message', event => {
      if (event.origin === location.origin && event.source === board && event.data?.ready === id) resolve();
    }, {signal});
  });
  const stopped = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
  const work = async () => {
    const items = await prepare();
    if (!items?.length) throw Error('보낼 이미지 또는 학습지가 없습니다.');
    const files = [];
    for (const item of items) files.push(await imageFile(item, signal));
    await ready;
    signal.throwIfAborted();
    const imported = new Promise((resolve, reject) => {
      channel.port1.onmessage = ({data}) => data?.ok ? resolve(files.length) : reject(Error(data?.error || '칠판에서 가져오지 못했습니다.'));
    });
    board.postMessage({assignmentImages:id, files}, location.origin, [channel.port2]);
    return imported;
  };
  try { return await Promise.race([work(), stopped]); }
  finally {
    clearInterval(closed);
    clearTimeout(timeout);
    controller.abort();
    channel.port1.close();
    channel.port2.close();
  }
}

export function receiveAssignmentImages(importFiles) {
  const url = new URL(location.href);
  const id = url.searchParams.get(transferKey);
  const sender = window.opener;
  if (!id || !sender) return;
  function receive(event) {
    if (event.origin !== location.origin || event.source !== sender || event.data?.assignmentImages !== id) return;
    const port = event.ports[0];
    if (!port) return;
    window.removeEventListener('message', receive);
    url.searchParams.delete(transferKey);
    history.replaceState(history.state, '', url);
    window.opener = null;
    (async () => {
      try {
        const files = event.data.files;
        if (!Array.isArray(files) || !files.length || !files.every(f => f instanceof File && f.type.startsWith('image/'))) throw Error('이미지 파일을 확인하세요.');
        await importFiles(files);
        port.postMessage({ok:true});
      } catch(error) {
        port.postMessage({ok:false, error:error.message || '가져오기를 완료하지 못했습니다.'});
      } finally {port.close();}
    })();
  }
  window.addEventListener('message', receive);
  sender.postMessage({ready:id}, location.origin);
}
