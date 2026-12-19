(() => {
  'use strict';

  // ---------- 저장소(휴대폰 안) ----------
  const LS = { settings: 'library.settings', books: 'library.books', syncedAt: 'library.syncedAt' };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let settings = load(LS.settings, {});
  let books = load(LS.books, []);

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = () => (settings.url || (window.LIBRARY_CONFIG && window.LIBRARY_CONFIG.API_URL) || '').trim();

  // ---------- 서버 통신 ----------
  async function api(action, payload = {}) {
    const url = apiUrl();
    if (!url || !settings.key) throw new Error('설정 탭에서 접속 키와 주소를 먼저 입력하세요.');
    // text/plain 으로 보내면 브라우저의 사전 확인(CORS preflight) 없이 Apps Script로 바로 전달됩니다.
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, key: settings.key, user: settings.user || '', ...payload })
    });
    let data;
    try { data = await res.json(); } catch { throw new Error('서버 응답을 읽지 못했습니다. 주소와 배포 설정(액세스: 모든 사용자)을 확인하세요.'); }
    if (!data.ok) throw new Error(data.error || '알 수 없는 오류');
    return data;
  }

  async function refresh(showToast) {
    setStatus('불러오는 중…');
    try {
      const data = await api('list');
      books = data.books;
      save(LS.books, books);
      save(LS.syncedAt, new Date().toISOString());
      renderAll();
      if (showToast) toast(`${totalCopies(books)}권을 불러왔어요`);
    } catch (e) {
      setStatus('불러오기 실패: ' + e.message);
      if (showToast) toast(e.message);
    }
  }

  function setStatus(msg) {
    const synced = load(LS.syncedAt, null);
    const t = synced ? '마지막 동기화: ' + new Date(synced).toLocaleString('ko-KR') : '아직 불러온 적 없음';
    $('#sync-status').textContent = msg || t;
    $('#settings-status').textContent = msg || t;
  }

  // ---------- 한글 초성 검색 ----------
  const CHO = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
  const isChoChar = (ch) => /[ㄱ-ㅎ]/.test(ch);
  function toChosung(str) {
    let out = '';
    for (const ch of str) {
      const c = ch.charCodeAt(0);
      out += (c >= 0xAC00 && c <= 0xD7A3) ? CHO[Math.floor((c - 0xAC00) / 588)] : ch;
    }
    return out;
  }
  const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
  const FIELDS = ['title', 'author', 'publisher', 'series'];

  function search(q) {
    const nq = norm(q);
    if (!nq) return [];
    const choOnly = [...nq].every(isChoChar);
    return books.filter(b => FIELDS.some(f => {
      const v = norm(b[f]);
      if (!v) return false;
      return choOnly ? toChosung(v).includes(nq) : (v.includes(nq) || (/[ㄱ-ㅎ]/.test(nq) && toChosung(v).includes(nq)));
    }));
  }

  const totalCopies = (list) => list.reduce((s, b) => s + (Number(b.copies) || 1), 0);

  // ---------- 화면 그리기 ----------
  function bookItem(b) {
    const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<div class="cover-ph"></div>';
    const series = b.series ? ` · ${esc(b.series)}${b.series_no ? ' ' + esc(b.series_no) : ''}` : '';
    return `<li data-id="${esc(b.id)}">${cover}<div class="info"><div class="title">${esc(b.title)}</div>
      <div class="meta">${esc(b.author)}${b.publisher ? ' · ' + esc(b.publisher) : ''}${series}</div></div>
      <div class="copies">${Number(b.copies) || 1}권</div></li>`;
  }

  function renderSearch() {
    const q = $('#search-input').value;
    const answer = $('#search-answer');
    const list = $('#search-results');
    if (!norm(q)) { answer.classList.add('hidden'); list.innerHTML = ''; return; }
    const found = search(q).sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    answer.classList.remove('hidden');
    if (found.length) {
      answer.className = 'answer yes';
      answer.innerHTML = `있음 ${totalCopies(found)}권${found.length > 1 ? `<span class="sub">${found.length}종류</span>` : ''}`;
    } else {
      answer.className = 'answer no';
      answer.innerHTML = `없음<br><button type="button" id="go-add">추가하기</button>`;
      $('#go-add').onclick = () => { showTab('add'); $('#add-form [name=title]').value = q; };
    }
    list.innerHTML = found.slice(0, 200).map(bookItem).join('');
  }

  function renderHome() {
    $('#total-count').textContent = totalCopies(books).toLocaleString('ko-KR');
    $('#home-sub').textContent = `책 종류 ${books.length.toLocaleString('ko-KR')}가지`;
  }

  function renderCategoryOptions() {
    const cats = [...new Set(books.map(b => b.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    $('#category-options').innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
  }

  function renderAll() { renderHome(); renderSearch(); renderCategoryOptions(); setStatus(); }

  // ---------- 책 상세(간단 버전: 권수 조정·삭제) ----------
  function openDetail(id) {
    const b = books.find(x => x.id === id);
    if (!b) return;
    const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : '<div class="cover-ph"></div>';
    $('#detail-content').innerHTML = `
      <div class="detail-head">${cover}<div><h2>${esc(b.title)}</h2><div class="muted">${esc(b.author)}</div></div></div>
      <dl>
        <dt>출판사</dt><dd>${esc(b.publisher) || '-'}</dd>
        <dt>시리즈</dt><dd>${esc(b.series) || '-'}${b.series_no ? ' ' + esc(b.series_no) : ''}</dd>
        <dt>카테고리</dt><dd>${esc(b.category) || '-'}</dd>
        <dt>ISBN</dt><dd>${esc(b.isbn13) || '-'}</dd>
        <dt>보유 권수</dt><dd><b>${Number(b.copies) || 1}권</b></dd>
        <dt>등록</dt><dd>${esc(b.added_at)} ${esc(b.added_by)}</dd>
      </dl>
      <div class="row">
        <button class="secondary" id="copies-minus">− 1권</button>
        <button class="secondary" id="copies-plus">+ 1권</button>
      </div>
      <button class="danger" id="delete-book">삭제</button>
      <p class="muted small">상세 정보 수정은 7단계에서 추가됩니다.</p>`;
    $('#detail').classList.remove('hidden');
    const busy = (on) => $('#detail-content').querySelectorAll('button').forEach(x => x.disabled = on);
    const changeCopies = async (delta) => {
      const n = (Number(b.copies) || 1) + delta;
      if (n < 1) return toast('1권보다 줄이려면 삭제를 누르세요');
      busy(true);
      try {
        const { book } = await api('update', { id: b.id, fields: { copies: n } });
        Object.assign(b, book); save(LS.books, books); renderAll(); openDetail(b.id);
      } catch (e) { toast(e.message); busy(false); }
    };
    $('#copies-minus').onclick = () => changeCopies(-1);
    $('#copies-plus').onclick = () => changeCopies(1);
    $('#delete-book').onclick = async () => {
      if (!confirm(`'${b.title}'을(를) 삭제할까요?`)) return;
      busy(true);
      try {
        await api('delete', { id: b.id });
        books = books.filter(x => x.id !== b.id); save(LS.books, books);
        closeDetail(); renderAll(); toast('삭제했어요');
      } catch (e) { toast(e.message); busy(false); }
    };
  }
  const closeDetail = () => $('#detail').classList.add('hidden');

  // ---------- 탭·알림 ----------
  function showTab(name) {
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    window.scrollTo(0, 0);
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  // ---------- 이벤트 연결 ----------
  document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#search-input').addEventListener('input', renderSearch);
  $('#search-results').addEventListener('click', e => { const li = e.target.closest('li'); if (li) openDetail(li.dataset.id); });
  $('#detail-close').onclick = closeDetail;
  $('#detail').addEventListener('click', e => { if (e.target.id === 'detail') closeDetail(); });

  const sf = $('#settings-form');
  sf.user.value = settings.user || '';
  sf.key.value = settings.key || '';
  sf.url.value = settings.url || (window.LIBRARY_CONFIG && window.LIBRARY_CONFIG.API_URL) || '';
  sf.addEventListener('submit', e => {
    e.preventDefault();
    settings = { user: sf.user.value, key: sf.key.value.trim(), url: sf.url.value.trim() };
    save(LS.settings, settings);
    refresh(true);
  });
  $('#refresh-btn').onclick = () => refresh(true);

  const af = $('#add-form');
  af.addEventListener('submit', async e => {
    e.preventDefault();
    const book = Object.fromEntries(new FormData(af).entries());
    const isbn = book.isbn13.replace(/[^0-9]/g, '');
    const dup = books.find(b => (isbn && b.isbn13 === isbn) || (norm(b.title) === norm(book.title) && norm(b.author) === norm(book.author)));
    if (dup && !confirm(`이미 있음: '${dup.title}' (${dup.copies}권)\n그래도 새로 추가할까요? (보유 권수를 늘리려면 취소 후 검색에서 책을 눌러 +1권)`)) return;
    const btn = af.querySelector('button'); btn.disabled = true;
    try {
      const { book: saved } = await api('add', { book });
      books.push(saved); save(LS.books, books); renderAll();
      af.reset(); af.copies.value = 1;
      toast(`'${saved.title}' 저장했어요`);
    } catch (err) { toast(err.message); }
    btn.disabled = false;
  });

  // ---------- 시작 ----------
  renderAll();
  if (!settings.key || !apiUrl()) { showTab('settings'); setStatus('처음 한 번 사용자 이름과 접속 키를 입력하세요.'); }
  else refresh(false);
})();
