import { drawDeviceQR } from '../../만능칠판8/js/device-qr.js';

document.addEventListener('click', event => {
  if (!event.target.closest('[data-page-qr]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'page-qr-dialog';
  dialog.setAttribute('aria-labelledby', 'page-qr-title');
  dialog.innerHTML = '<h2 id="page-qr-title"></h2><p>휴대폰이나 태블릿 카메라로 스캔하세요.</p><canvas aria-label="현재 페이지 접속 QR 코드"></canvas><a></a><form method="dialog"><button autofocus>닫기</button></form>';
  const url = location.href;
  dialog.querySelector('h2').textContent = document.title + ' · 접속 QR';
  const link = dialog.querySelector('a');
  link.href = url;
  link.textContent = url;
  try {
    drawDeviceQR(dialog.querySelector('canvas'), url);
  } catch {
    dialog.querySelector('canvas').hidden = true;
    dialog.querySelector('p').textContent = 'QR을 만들 수 없습니다. 아래 주소를 복사하세요.';
  }
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
});

