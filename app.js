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
      answer.innerHTML = `없음<br><button type="button" id="go-add">바코드로 추가</button>`;
      $('#go-add').onclick = () => { showTab('add'); clearAdd(); $('#add-form [name=title]').value = q; startScan(); };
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

  // ---------- 추가: 바코드 스캔 · ISBN 조회 · 저장 (4단계) ----------
  const af = $('#add-form');
  let apiCategory = '';      // 도서 API가 준 카테고리(사용자가 바꾸면 manual로 저장)
  let dupTarget = null;      // 중복으로 감지된 기존 책

  function clearAdd() {
    af.reset(); af.copies.value = 1; af.cover_url.value = '';
    apiCategory = ''; dupTarget = null;
    $('#add-cover').classList.add('hidden'); $('#add-cover').innerHTML = '';
    $('#category-path').textContent = '';
    $('#dup-box').classList.add('hidden');
    $('#lookup-msg').textContent = '';
    $('#isbn-input').value = '';
  }

  function fillForm(b) {
    ['title', 'author', 'publisher', 'series', 'series_no', 'category', 'isbn13', 'cover_url'].forEach(k => {
      if (b[k] !== undefined && b[k] !== '') af[k].value = b[k];
    });
    apiCategory = b.category || '';
    $('#category-path').textContent = b.category_path ? `분류: ${b.category_path}` : '';
    const c = $('#add-cover');
    if (b.cover_url) { c.innerHTML = `<img src="${esc(b.cover_url)}" alt="">`; c.classList.remove('hidden'); }
    else c.classList.add('hidden');
  }

  function showDup(b, reason) {
    dupTarget = b;
    $('#dup-text').innerHTML = `<b>이미 있음</b> (${esc(reason)})<br>'${esc(b.title)}' · ${esc(b.author)} · 지금 <b>${Number(b.copies) || 1}권</b><br>보유 권수를 늘릴까요?`;
    $('#dup-box').classList.remove('hidden');
    $('#dup-box').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const isbnDigits = (s) => String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  function validIsbn13(s) {
    if (!/^97[89]\d{10}$/.test(s)) return false;
    const sum = [...s.slice(0, 12)].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
    return (10 - (sum % 10)) % 10 === Number(s[12]);
  }

  async function lookup(raw) {
    const isbn = isbnDigits(raw);
    if (isbn.length !== 13 && isbn.length !== 10) return toast('ISBN 13자리를 입력하세요');
    const keepTitle = af.title.value;
    clearAdd();
    $('#isbn-input').value = isbn;
    af.isbn13.value = isbn;
    const existing = books.find(b => b.isbn13 && b.isbn13 === isbn);
    if (existing) { showDup(existing, '같은 ISBN'); return; }
    const msg = $('#lookup-msg');
    msg.textContent = '도서 정보를 찾는 중…';
    $('#isbn-lookup').disabled = true;
    try {
      const r = await api('lookupIsbn', { isbn });
      if (r.found) {
        fillForm(r.book);
        const names = { kakao: '카카오', nl: '국립중앙도서관' };
        msg.textContent = `${r.source.split('+').map(x => names[x] || x).join('·')}에서 찾았어요. 확인 후 저장을 누르세요.`;
        const same = books.find(b => norm(b.title) === norm(r.book.title) && norm(b.author) === norm(r.book.author));
        if (same) showDup(same, '같은 제목·작가');
      } else {
        if (keepTitle) af.title.value = keepTitle;
        msg.textContent = '도서 정보를 찾지 못했어요. 아래에 직접 입력해 주세요.';
        af.title.focus();
      }
    } catch (e) {
      msg.textContent = '조회 실패: ' + e.message;
    }
    $('#isbn-lookup').disabled = false;
  }

  $('#isbn-lookup').onclick = () => lookup($('#isbn-input').value);
  $('#isbn-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookup(e.target.value); } });
  $('#add-clear').onclick = clearAdd;
  $('#dup-cancel').onclick = clearAdd;
  $('#dup-new').onclick = () => { $('#dup-box').classList.add('hidden'); dupTarget = null; af.dataset.forceNew = '1'; };
  $('#dup-plus').onclick = async () => {
    const b = dupTarget; if (!b) return;
    const btn = $('#dup-plus'); btn.disabled = true;
    try {
      const { book } = await api('update', { id: b.id, fields: { copies: (Number(b.copies) || 1) + 1 } });
      Object.assign(b, book); save(LS.books, books); renderAll();
      toast(`'${b.title}' ${book.copies}권이 됐어요`);
      clearAdd(); window.scrollTo(0, 0);
    } catch (e) { toast(e.message); }
    btn.disabled = false;
  };

  af.addEventListener('submit', async e => {
    e.preventDefault();
    const book = Object.fromEntries(new FormData(af).entries());
    book.isbn13 = isbnDigits(book.isbn13);
    book.category_source = book.category ? (apiCategory && book.category === apiCategory ? 'api' : 'manual') : '';
    if (!af.dataset.forceNew) {
      const dup = books.find(b => (book.isbn13 && b.isbn13 === book.isbn13)
        || (norm(b.title) === norm(book.title) && norm(b.author) === norm(book.author)));
      if (dup) { showDup(dup, dup.isbn13 && dup.isbn13 === book.isbn13 ? '같은 ISBN' : '같은 제목·작가'); return; }
    }
    const btn = af.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const { book: saved } = await api('add', { book });
      books.push(saved); save(LS.books, books); renderAll();
      clearAdd(); delete af.dataset.forceNew;
      window.scrollTo(0, 0);
      toast(`'${saved.title}' 저장했어요`);
    } catch (err) { toast(err.message); }
    btn.disabled = false;
  });

  // 카메라로 EAN-13(ISBN) 읽기. 라이브러리(약 440KB)는 처음 스캔할 때만 불러옵니다.
  let scanControls = null;
  function loadZxing() {
    if (window.ZXingBrowser) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'vendor/zxing-browser.min.js';
      sc.onload = resolve; sc.onerror = () => reject(new Error('바코드 인식 모듈을 불러오지 못했어요'));
      document.head.appendChild(sc);
    });
  }
  async function startScan() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('이 브라우저는 카메라를 쓸 수 없어요. ISBN을 직접 입력하세요.');
    $('#scanner').classList.remove('hidden');
    try {
      await loadZxing();
      const reader = new ZXingBrowser.BrowserMultiFormatOneDReader();
      scanControls = await reader.decodeFromConstraints(
        { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        $('#scan-video'),
        (result) => {
          if (!result) return;
          const text = result.getText();
          if (!validIsbn13(text)) return; // 가격 바코드(부가기호) 등은 무시
          stopScan();
          if (navigator.vibrate) navigator.vibrate(80);
          lookup(text);
        });
    } catch (e) {
      stopScan();
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      toast(denied ? '카메라 권한이 필요해요. 설정 > 앱 > Safari > 카메라에서 허용해 주세요.' : (e.message || '카메라를 열지 못했어요'));
    }
  }
  function stopScan() {
    try { scanControls && scanControls.stop(); } catch (e) {}
    scanControls = null;
    $('#scanner').classList.add('hidden');
  }
  $('#scan-btn').onclick = startScan;
  $('#scan-cancel').onclick = stopScan;
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopScan(); });

  // ---------- 시작 ----------
  renderAll();
  if (!settings.key || !apiUrl()) { showTab('settings'); setStatus('처음 한 번 사용자 이름과 접속 키를 입력하세요.'); }
  else refresh(false);
})();
