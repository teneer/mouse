import { store, getStillAvatarUrl } from './store.js';
import { applyStudentScoreBatch } from './score-engine.js';
import { useCloudHome } from '../통합/cloud-home.mjs';
import { scoreSummary } from '../통합/score-summary.mjs';
import { acceptTeacherSession, requireTeacher, logoutTeacher } from '../통합/teacher-session.mjs';

const byId = id => document.getElementById(id);
const scoreDialog = byId('mobile-score-dialog');
const scoreForm = byId('mobile-score-form');
const roster = byId('mobile-students');
const search = byId('mobile-search');
const searchNumber = value => String(value ?? '').replace(/^0+(?=\d)/, '');
const historyDate = new Intl.DateTimeFormat('ko-KR', {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
let editingStudentId;
let saving = false;
let feedbackTimer;

function textElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function showFeedback(message) {
  const status = byId('mobile-feedback');
  clearTimeout(feedbackTimer);
  status.textContent = message;
  feedbackTimer = setTimeout(() => { status.textContent = ''; }, 4000);
}

function studentRow(student, groups) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'student-row';
  row.dataset.id = student.id;
  row.disabled = !!student.absent;
  row.setAttribute('aria-label', `${student.number}번 ${student.name}, 쑥쑥점수 ${student.score}점, ${student.absent ? '결석' : '점수 입력'}`);
  const avatar = document.createElement('img');
  avatar.src = getStillAvatarUrl(student.avatarId);
  avatar.alt = '';
  avatar.loading = 'lazy';
  const identity = document.createElement('span');
  identity.className = 'student-text';
  const detail = [student.number + '번', groups.get(student.groupId), student.absent ? '결석' : ''].filter(Boolean).join(' · ');
  identity.append(textElement('strong', student.name), textElement('small', detail));
  const score = textElement('span', student.score, 'student-score');
  score.append(textElement('small', '점'));
  row.append(avatar, identity, score);
  return row;
}

function renderRoster() {
  const state = store.getState();
  const groups = new Map(state.groups.map(group => [group.id, group.name]));
  const term = search.value.trim().toLocaleLowerCase('ko-KR');
  const number = /^(\d+)\s*번?$/.exec(term);
  const students = state.students.filter(student => !student.trashed);
  const visible = students.filter(student => !term || String(student.name).toLocaleLowerCase('ko-KR').includes(term)
    || (number && searchNumber(student.number) === searchNumber(number[1])));
  visible.sort((a, b) => Number(a.number) - Number(b.number));
  const rows = visible.map(student => studentRow(student, groups));
  const focusedId = document.activeElement?.closest('.student-row')?.dataset.id;
  roster.replaceChildren(...rows);
  if (focusedId) rows.find(row => row.dataset.id === focusedId)?.focus({preventScroll:true});
  if (!rows.length) roster.append(textElement('p', term ? '검색 결과가 없습니다.' : '등록된 학생이 없습니다.', 'list-empty'));
  byId('mobile-count').textContent = students.length;
}

function renderScores(summary, history) {
  byId('mobile-eggs').textContent = summary.eggs;
  const groupList = byId('mobile-groups');
  groupList.replaceChildren(...summary.groups.map(group => {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.append(textElement('strong', group.name));
    row.append(name, textElement('b', group.score + '점'));
    return row;
  }));
  if (!summary.groups.length) groupList.append(textElement('li', '등록된 모둠이 없습니다.', 'list-empty'));
  const historyList = byId('mobile-history');
  historyList.replaceChildren(...history.slice(0, 10).map(entry => {
    const row = document.createElement('li');
    const details = document.createElement('span');
    const names = entry.studentNames || [];
    const who = names.length > 1 ? names[0] + ' 외 ' + (names.length - 1) + '명' : names[0];
    const when = new Date(entry.timestamp);
    details.append(textElement('strong', entry.reason || '점수 기록'), textElement('small',
      [who, Number.isFinite(when.getTime()) ? historyDate.format(when) : ''].filter(Boolean).join(' · ')));
    const unit = entry.kind === 'egg' ? '개' : '점';
    const change = entry.kind === 'reset' ? '초기화' : entry.kind === 'adjust' ? '조정' :
      (entry.delta > 0 ? '+' : '') + entry.delta + unit;
    row.append(details, textElement('b', entry.reverted ? '되돌림' : change));
    return row;
  }));
  if (!history.length) historyList.append(textElement('li', '아직 점수 기록이 없습니다.', 'list-empty'));
}

function render(state) {
  byId('mobile-class-name').textContent = state.classInfo.name;
  const board = new URL('../만능칠판8/index.html', location.href);
  if (store.remote?.boardKey) board.hash = 'score=' + store.remote.boardKey;
  byId('mobile-board').href = board.href;
  renderRoster();
  renderScores(scoreSummary(state), state.history);
}

function setTab(tab) {
  for (const panel of document.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== tab;
  for (const button of document.querySelectorAll('[data-tab]')) {
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  byId('settings-dialog').open = false;
  window.scrollTo(0, 0);
}

roster.addEventListener('click', event => {
  const row = event.target.closest('.student-row');
  if (!row || row.disabled) return;
  const student = store.getState().students.find(item => String(item.id) === row.dataset.id);
  if (!student || student.trashed || student.absent) return;
  editingStudentId = student.id;
  scoreForm.reset();
  byId('mobile-score-title').textContent = student.name + ' · 쑥쑥점수';
  byId('mobile-score-error').textContent = '';
  scoreDialog.showModal();
});
byId('mobile-cancel').onclick = () => scoreDialog.close();
scoreDialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
scoreDialog.addEventListener('close', () => {
  Array.from(roster.querySelectorAll('.student-row')).find(row => row.dataset.id === String(editingStudentId))?.focus({preventScroll:true});
  editingStudentId = undefined;
});
scoreForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving || !scoreForm.reportValidity()) return;
  const student = store.getState().students.find(item => item.id === editingStudentId);
  if (!student || student.trashed || student.absent) {
    scoreDialog.close();
    showFeedback('학생 상태가 변경되어 점수를 입력할 수 없습니다.');
    return;
  }
  const points = byId('mobile-points').valueAsNumber;
  const direction = Number(scoreForm.elements.direction.value);
  if (!Number.isInteger(points) || points < 1 || points > 99 || ![1, -1].includes(direction)) return;
  saving = true;
  byId('mobile-save').disabled = byId('mobile-cancel').disabled = true;
  byId('mobile-score-error').textContent = '';
  try {
    const outcome = await applyStudentScoreBatch({ studentIds:[student.id], delta:direction * points, reason:byId('mobile-reason').value });
    scoreDialog.close();
    showFeedback(outcome ? `${student.name} · ${direction > 0 ? '으쓱' : '머쓱'} ${points}점 저장` : '학생 명단이 변경되었습니다.');
  } catch (error) {
    byId('mobile-score-error').textContent = error.message || '점수를 저장하지 못했습니다. 연결 상태를 확인해 주세요.';
  } finally {
    saving = false;
    byId('mobile-save').disabled = byId('mobile-cancel').disabled = false;
  }
});

for (const button of document.querySelectorAll('[data-tab]')) {
  button.addEventListener('click', event => { event.preventDefault(); setTab(button.dataset.tab); });
}
for (const link of document.querySelectorAll('#mobile-desktop, [data-desktop-mode]')) {
  const url = new URL('index.html', location.href);
  url.searchParams.set('view', 'desktop');
  if (link.dataset.desktopMode) url.searchParams.set('mode', link.dataset.desktopMode);
  const classroom = new URLSearchParams(location.search).get('classroom');
  if (['0','1'].includes(classroom)) url.searchParams.set('classroom', classroom);
  link.href = url.href;
}
search.addEventListener('input', renderRoster);
byId('mobile-retry').onclick = () => location.reload();
byId('mobile-logout').onclick = logoutTeacher;

async function start() {
  const settings = byId('settings-dialog');
  settings.hidden = true;
  const cloud = useCloudHome();
  if (cloud) {
    const {enterTeacher} = await import('./teacher-access.mjs');
    await enterTeacher();
    acceptTeacherSession();
  } else {
    await requireTeacher();
  }
  settings.hidden = false;
  if (cloud) await store.initTeacherCloud({allowCreate:false});
  else await store.init();
  byId('mobile-session-state').textContent = cloud ? 'Firebase 학급' : '이 기기의 학급';
  render(store.getState());
  store.subscribe(render);
  byId('mobile-start').hidden = true;
  byId('mobile-app').hidden = false;
}

start().catch(error => {
  const missing = error.code === 'classroom/not-registered';
  if (missing) {
    byId('mobile-class-name').textContent = '우리 학급';
    byId('mobile-session-state').textContent = '학급 등록 대기';
    byId('mobile-eggs').textContent = byId('mobile-count').textContent = '—';
    search.disabled = true;
    roster.replaceChildren(textElement('p', '학급 등록 후 학생 목록이 표시됩니다.', 'list-empty'));
    for (const id of ['mobile-groups','mobile-history']) byId(id).replaceChildren(textElement('li', '학급 등록 후 확인할 수 있습니다.', 'list-empty'));
    byId('mobile-app').hidden = false;
  }
  byId('mobile-start').querySelector('p').textContent = missing ? error.message : '학급을 열지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  byId('mobile-retry').hidden = false;
});
