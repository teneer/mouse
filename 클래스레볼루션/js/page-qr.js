import { drawDeviceQR } from '../../만능칠판8/js/device-qr.js';

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-page-qr]');
  if (!trigger) return;
  const url = trigger.closest('[data-page-qr-url]')?.dataset.pageQrUrl || location.href;
  const dialog = document.createElement('dialog');
  dialog.className = 'page-qr-dialog';
  dialog.setAttribute('aria-labelledby', 'page-qr-title');
  dialog.innerHTML = `
    <div class="cr-brand-band"><span class="cr-sprout" aria-hidden="true"></span>클래스레볼루션</div>
    <div class="qr-body">
      <h2 id="page-qr-title"></h2>
      <p>휴대폰이나 태블릿 카메라로 스캔하세요.</p>
      <canvas aria-label="현재 페이지 접속 QR 코드"></canvas>
      <input readonly aria-label="접속 주소" hidden>
      <form method="dialog"><button autofocus>닫기</button></form>
    </div>`;
  dialog.querySelector('h2').textContent = document.querySelector('script[data-qr-label]').dataset.qrLabel + ' 접속 QR';
  try {
    drawDeviceQR(dialog.querySelector('canvas'), url);
  } catch {
    dialog.querySelector('canvas').hidden = true;
    const address = dialog.querySelector('input');
    address.value = url;
    address.hidden = false;
    dialog.querySelector('p').textContent = '아래 주소를 복사해 다른 기기에서 여세요.';
  }
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    trigger.focus();
  }, { once: true });
  dialog.showModal();
});
