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
  // 여러 권 선택 상태: { scope: 'search' | 'list', ids: Set, visible: [id] }
  let sel = null;

  function bookItem(b, scope) {
    const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<div class="cover-ph"></div>';
    const series = b.series ? ` · ${esc(b.series)}${b.series_no ? ' ' + esc(b.series_no) : ''}` : '';
    const picking = sel && scope && sel.scope === scope;
    const on = picking && sel.ids.has(b.id);
    return `<li data-id="${esc(b.id)}" class="${on ? 'picked' : ''}">${picking ? `<span class="pick">${on ? '✓' : ''}</span>` : ''}${cover}<div class="info"><div class="title">${esc(b.title)}</div>
      <div class="meta">${esc(b.author)}${b.publisher ? ' · ' + esc(b.publisher) : ''}${series}</div></div>
      <div class="copies">${Number(b.copies) || 1}권</div></li>`;
  }

  function renderSearch() {
    const q = $('#search-input').value;
    const answer = $('#search-answer');
    const list = $('#search-results');
    if (!norm(q)) { answer.classList.add('hidden'); $('#search-tools').classList.add('hidden'); list.innerHTML = ''; if (sel && sel.scope === 'search') endSelect(); return; }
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
    const shown = found.slice(0, 200);
    $('#search-tools').classList.toggle('hidden', !found.length);
    $('#search-select').textContent = sel && sel.scope === 'search' ? '선택 취소' : '선택';
    if (sel && sel.scope === 'search') sel.visible = shown.map(b => b.id);
    list.innerHTML = shown.map(b => bookItem(b, 'search')).join('');
  }

  // ---------- 홈 통계 (6단계) ----------
  const splitAuthors = (a) => String(a || '').split(/\s*[·,]\s*/).map(x => x.trim()).filter(Boolean);
  const STAT_KEYS = {
    category: { label: '카테고리', of: b => [b.category || '미분류'] },
    author: { label: '작가', of: b => splitAuthors(b.author) },
    publisher: { label: '출판사', of: b => b.publisher ? [b.publisher] : [] },
    series: { label: '시리즈', of: b => b.series ? [b.series] : [] }
  };

  /** 항목별 [이름, 권수(copies 합), 종류 수]를 권수 많은 순으로 */
  function groupCount(kind) {
    const m = new Map();
    books.forEach(b => STAT_KEYS[kind].of(b).forEach(k => {
      const v = m.get(k) || { name: k, copies: 0, titles: 0 };
      v.copies += Number(b.copies) || 1; v.titles += 1; m.set(k, v);
    }));
    return [...m.values()].sort((a, b) => b.copies - a.copies || a.name.localeCompare(b.name, 'ko'));
  }

  const statsOpen = {};  // '더 보기' 펼침 상태
  function statSection(kind, title, limit) {
    let rows = groupCount(kind);
    if (kind === 'category') {   // 미분류는 맨 아래
      rows = rows.filter(r => r.name !== '미분류').concat(rows.filter(r => r.name === '미분류'));
    }
    if (!rows.length) return `<section class="stat"><h2>${title}</h2><p class="muted small">아직 없어요</p></section>`;
    const max = Math.max(...rows.map(r => r.copies));
    const shown = statsOpen[kind] || !limit ? rows : rows.slice(0, limit);
    const items = shown.map((r, i) => `
      <li data-kind="${kind}" data-name="${esc(r.name)}" class="${r.name === '미분류' ? 'none' : ''}">
        <span class="rank">${kind === 'category' ? '' : i + 1}</span>
        <span class="name">${esc(r.name)}</span>
        <span class="bar"><i style="width:${Math.max(2, r.copies / max * 100)}%"></i></span>
        <span class="num">${r.copies.toLocaleString('ko-KR')}권</span>
      </li>`).join('');
    const more = limit && rows.length > limit
      ? `<button type="button" class="more" data-more="${kind}">${statsOpen[kind] ? '접기' : `전체 ${rows.length}개 보기`}</button>` : '';
    return `<section class="stat"><h2>${title}</h2><ul class="bars${kind === 'category' ? ' norank' : ''}">${items}</ul>${more}</section>`;
  }

  function renderHome() {
    $('#total-count').textContent = totalCopies(books).toLocaleString('ko-KR');
    const n = (k) => groupCount(k).length.toLocaleString('ko-KR');
    $('#home-sub').textContent = books.length
      ? `${books.length.toLocaleString('ko-KR')}종 · 작가 ${n('author')}명 · 출판사 ${n('publisher')}곳`
      : '아직 등록된 책이 없어요. 추가 탭에서 등록해 보세요.';
    $('#stats').innerHTML = books.length ? [
      statSection('category', '카테고리별', 0),
      statSection('author', '작가 상위 10', 10),
      statSection('publisher', '출판사 상위 10', 10),
      statSection('series', '시리즈별', 10)
    ].join('') : '';
  }

  /** 통계 항목을 누르면 그 책 목록을 시트로 보여 줌 */
  let listReturn = null;
  function openList(kind, name, keepScroll) {
    const list = books.filter(b => STAT_KEYS[kind].of(b).includes(name)).sort((a, b) =>
      kind === 'series'
        ? (Number(a.series_no) || 1e9) - (Number(b.series_no) || 1e9) || a.title.localeCompare(b.title, 'ko')
        : a.title.localeCompare(b.title, 'ko'));
    listReturn = { kind, name };
    $('#detail-content').innerHTML = `
      <p class="muted small">${STAT_KEYS[kind].label}</p>
      <h2 class="list-title">${esc(name)}</h2>
      <div class="list-tools"><span class="muted">${totalCopies(list)}권 · ${list.length}종</span>
        ${list.length ? `<button type="button" class="link" id="list-select">${sel && sel.scope === 'list' ? '선택 취소' : '선택'}</button>` : ''}</div>
      <ul class="book-list" id="list-books">${list.map(b => bookItem(b, 'list')).join('')}</ul>`;
    if (sel && sel.scope === 'list') sel.visible = list.map(b => b.id);
    $('#detail').classList.remove('hidden');
    if (!keepScroll) $('.sheet-body').scrollTop = 0;
    $('#list-books').onclick = e => {
      const li = e.target.closest('li'); if (!li) return;
      if (sel && sel.scope === 'list') togglePick(li.dataset.id); else openDetail(li.dataset.id, true);
    };
    if (list.length) $('#list-select').onclick = () => sel ? endSelect() : startSelect('list');
  }

  $('#stats').addEventListener('click', e => {
    const more = e.target.closest('[data-more]');
    if (more) { statsOpen[more.dataset.more] = !statsOpen[more.dataset.more]; renderHome(); return; }
    const li = e.target.closest('li[data-kind]');
    if (li) openList(li.dataset.kind, li.dataset.name);
  });

  function renderCategoryOptions() {
    const cats = [...new Set(books.map(b => b.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    $('#category-options').innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
  }

  function renderAll() { renderHome(); renderSearch(); renderCategoryOptions(); renderCategoryAdmin(); setStatus(); }

  // ---------- 책 상세(간단 버전: 권수 조정·삭제) ----------
  function openDetail(id, fromList) {
    const b = books.find(x => x.id === id);
    if (!b) return;
    if (!fromList) listReturn = null;
    const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : '<div class="cover-ph"></div>';
    $('#detail-content').innerHTML = `
      ${listReturn ? `<button type="button" class="back" id="detail-back">‹ ${esc(listReturn.name)}</button>` : ''}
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
      <button class="primary" id="edit-book">수정</button>
      <button class="danger" id="delete-book">삭제</button>`;
    $('#detail').classList.remove('hidden');
    const busy = (on) => $('#detail-content').querySelectorAll('button').forEach(x => x.disabled = on);
    const changeCopies = async (delta) => {
      const n = (Number(b.copies) || 1) + delta;
      if (n < 1) return toast('1권보다 줄이려면 삭제를 누르세요');
      busy(true);
      try {
        const { book } = await api('update', { id: b.id, fields: { copies: n } });
        Object.assign(b, book); save(LS.books, books); renderAll(); openDetail(b.id, !!listReturn);
      } catch (e) { toast(e.message); busy(false); }
    };
    $('#edit-book').onclick = () => openEdit(b.id);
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
  const closeDetail = () => {
    $('#detail').classList.add('hidden'); listReturn = null;
    if (sel && sel.scope === 'list') { sel = null; $('#select-bar').classList.add('hidden'); document.body.classList.remove('selecting'); }
  };
  $('#detail').addEventListener('click', e => {
    if (e.target.id === 'detail-back' && listReturn) openList(listReturn.kind, listReturn.name);
  });

  // ---------- 탭·알림 ----------
  function showTab(name) {
    if (sel) { sel = null; $('#select-bar').classList.add('hidden'); document.body.classList.remove('selecting'); renderSearch(); }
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
  $('#search-results').addEventListener('click', e => {
    const li = e.target.closest('li'); if (!li) return;
    if (sel && sel.scope === 'search') togglePick(li.dataset.id); else openDetail(li.dataset.id);
  });
  $('#search-select').onclick = () => sel ? endSelect() : startSelect('search');

  // ---------- 여러 권 선택 · 삭제 ----------
  function redrawSelect() {
    // 통계 목록 시트가 열려 있으면 그 목록을, 아니면 검색 결과를 다시 그림
    if (listReturn && $('#list-books') && !$('#detail').classList.contains('hidden')) openList(listReturn.kind, listReturn.name, true);
    renderSearch();
    $('#select-bar').classList.toggle('hidden', !sel);
    document.body.classList.toggle('selecting', !!sel);
    if (!sel) return;
    const n = sel.ids.size;
    $('#sel-delete').textContent = n ? `${n}종 삭제` : '삭제';
    $('#sel-delete').disabled = !n;
    const all = sel.visible && sel.visible.length && sel.visible.every(id => sel.ids.has(id));
    $('#sel-all').textContent = all ? '전체 해제' : '전체 선택';
  }
  function startSelect(scope) { sel = { scope, ids: new Set(), visible: [] }; redrawSelect(); }
  function endSelect() { if (!sel) return; sel = null; redrawSelect(); }
  function togglePick(id) { sel.ids.has(id) ? sel.ids.delete(id) : sel.ids.add(id); redrawSelect(); }

  $('#sel-cancel').onclick = endSelect;
  $('#sel-all').onclick = () => {
    const all = sel.visible.every(id => sel.ids.has(id));
    sel.visible.forEach(id => all ? sel.ids.delete(id) : sel.ids.add(id));
    redrawSelect();
  };
  $('#sel-delete').onclick = async () => {
    const ids = [...sel.ids];
    const picked = books.filter(b => sel.ids.has(b.id));
    const names = picked.slice(0, 5).map(b => `· ${b.title}`).join('\n') + (picked.length > 5 ? `\n… 외 ${picked.length - 5}권` : '');
    const copies = totalCopies(picked);
    if (!confirm(`${picked.length}종${copies > picked.length ? `(보유 ${copies}권 전부)` : ''}을 삭제할까요? 되돌릴 수 없어요.\n\n${names}`)) return;
    const btn = $('#sel-delete'); btn.disabled = true; btn.textContent = '삭제 중…';
    try {
      const { ids: gone } = await api('bulkDelete', { ids });
      const goneSet = new Set(gone);
      books = books.filter(b => !goneSet.has(b.id)); save(LS.books, books);
      const scope = sel.scope;
      sel = null;
      renderAll(); redrawSelect();
      if (scope === 'list' && listReturn) openList(listReturn.kind, listReturn.name);
      toast(`${gone.length}종을 삭제했어요`);
    } catch (e) { toast(e.message); redrawSelect(); }
  };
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

  // ---------- 추가: CSV 일괄 불러오기 (5단계) ----------
  document.querySelectorAll('.segment button').forEach(btn => btn.onclick = () => {
    document.querySelectorAll('.segment button').forEach(b => b.classList.toggle('active', b === btn));
    $('#add-single').classList.toggle('hidden', btn.dataset.mode !== 'single');
    $('#add-bulk').classList.toggle('hidden', btn.dataset.mode !== 'bulk');
  });

  const CSV_FIELDS = ['title', 'author', 'publisher', 'series', 'series_no', 'note'];
  const LS_DRAFT = 'library.csvDraft';
  $('#csv-input').value = localStorage.getItem(LS_DRAFT) || '';
  $('#csv-input').addEventListener('input', e => localStorage.setItem(LS_DRAFT, e.target.value));

  /** 따옴표·쉼표를 처리하는 CSV 파서. 머리글이 없으면 기본 열 순서로 읽습니다. */
  function parseCsv(text) {
    text = String(text || '').replace(/^\uFEFF/, '').replace(/^\s*```[a-z]*\s*$/gim, '');
    const rows = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(x => x.trim())) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field); if (row.some(x => x.trim())) rows.push(row);
    if (!rows.length) return [];
    let cols = CSV_FIELDS;
    const head = rows[0].map(x => x.trim().toLowerCase());
    if (head.includes('title')) { cols = head; rows.shift(); }
    return rows.map(r => {
      const o = {};
      cols.forEach((c, i) => { if (CSV_FIELDS.includes(c)) o[c] = String(r[i] ?? '').trim(); });
      o.series_no = String(o.series_no || '').replace(/[^0-9]/g, '');
      return o;
    }).filter(o => o.title);
  }

  let bulk = [];   // [{ src, book, found, looked, status, target, check, edited }]
  const sameBook = (a, b) => norm(a.title) === norm(b.title) && norm(a.author) === norm(b.author);

  /** 이미 있는 책(서재) 또는 CSV 안의 앞줄과 겹치는지 판정 */
  function classify(i) {
    const r = bulk[i];
    const b = r.book;
    const ex = books.find(x => (b.isbn13 && x.isbn13 === b.isbn13) || sameBook(x, b));
    if (ex) { r.target = { type: 'existing', id: ex.id }; r.status = 'dup'; return; }
    for (let j = 0; j < i; j++) {
      const o = bulk[j].book;
      if ((b.isbn13 && o.isbn13 === b.isbn13) || sameBook(o, b)) { r.target = { type: 'row', idx: j }; r.status = 'dup'; return; }
    }
    r.target = null;
    r.status = !r.looked ? 'wait' : (r.found || r.edited ? 'new' : 'nf');
  }

  function mergeApi(r, api) {
    const b = r.book;
    ['title', 'author', 'publisher', 'series', 'series_no'].forEach(f => { b[f] = r.src[f] || (api && api[f]) || ''; });
    if (api) {
      b.isbn13 = api.isbn13 || ''; b.cover_url = api.cover_url || '';
      b.category = api.category || ''; b.category_source = api.category ? 'api' : '';
    }
  }

  function renderBulk() {
    const counts = { new: 0, nf: 0, dup: 0, wait: 0 };
    bulk.forEach(r => counts[r.status]++);
    const checked = bulk.filter(r => r.check).length;
    $('#bulk-summary').textContent = `${bulk.length}줄 · 새 책 ${counts.new} · 못 찾음 ${counts.nf} · 이미 있음 ${counts.dup}`
      + (counts.wait ? ` · 조회 대기 ${counts.wait}` : '');
    $('#bulk-save').textContent = `선택한 ${checked}줄 저장`;
    $('#bulk-save').disabled = !checked || counts.wait > 0;
    const label = { new: '<span class="st new">새 책</span>', nf: '<span class="st nf">정보 못 찾음</span>', wait: '<span class="st wait">조회 중</span>' };
    $('#bulk-list').innerHTML = bulk.map((r, i) => {
      const b = r.book;
      let tag = label[r.status] || '';
      if (r.status === 'dup') {
        if (r.target.type === 'existing') {
          const ex = books.find(x => x.id === r.target.id);
          tag = `<span class="st dup">이미 있음 (${ex ? Number(ex.copies) || 1 : '?'}권)</span>`;
        } else tag = `<span class="st dup">CSV ${r.target.idx + 1}번째 줄과 같음</span>`;
      }
      if (/확인/.test(r.src.note || '')) tag += '<span class="st chk">확인필요</span>';
      const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy">` : '<div class="cover-ph"></div>';
      const series = b.series ? ` · ${esc(b.series)}${b.series_no ? ' ' + esc(b.series_no) : ''}` : '';
      return `<li data-i="${i}" class="s-${r.status}"><input type="checkbox" ${r.check ? 'checked' : ''} ${r.status === 'wait' ? 'disabled' : ''}>
        ${cover}<div class="info"><div class="title">${i + 1}. ${esc(b.title)}</div>
        <div class="meta">${esc(b.author)}${b.publisher ? ' · ' + esc(b.publisher) : ''}${series}${b.category ? ' · ' + esc(b.category) : ''}</div>
        <div class="tags">${tag}</div></div></li>`;
    }).join('');
  }

  async function lookupRows(indexes) {
    const CHUNK = 20;
    for (let k = 0; k < indexes.length; k += CHUNK) {
      const part = indexes.slice(k, k + CHUNK);
      $('#bulk-progress').textContent = `책 정보 찾는 중… ${Math.min(k + CHUNK, indexes.length)} / ${indexes.length}`;
      try {
        const { results } = await api('searchBook', { items: part.map(i => ({ title: bulk[i].src.title, author: bulk[i].src.author, publisher: bulk[i].src.publisher })) });
        part.forEach((i, n) => {
          const r = bulk[i], res = results[n];
          r.looked = true; r.found = !!(res && res.found);
          mergeApi(r, r.found ? res.book : null);
        });
      } catch (e) {
        part.forEach(i => { bulk[i].looked = true; bulk[i].found = false; });
        $('#bulk-progress').textContent = '조회 실패: ' + e.message;
        toast(e.message);
      }
      part.forEach(i => { classify(i); bulk[i].check = bulk[i].status !== 'dup'; });
      // 앞줄 결과가 바뀌면 뒷줄의 CSV 중복 판정도 다시
      bulk.forEach((r, i) => { if (r.looked) { const before = r.status; classify(i); if (before !== r.status) r.check = r.status !== 'dup'; } });
      renderBulk();
    }
    if (!/실패/.test($('#bulk-progress').textContent)) $('#bulk-progress').textContent = '조회를 마쳤어요. 확인 후 저장하세요.';
  }

  $('#csv-preview').onclick = async () => {
    const parsed = parseCsv($('#csv-input').value);
    if (!parsed.length) return toast('읽을 수 있는 줄이 없어요. 첫 줄에 title,author,… 머리글이 있는지 확인하세요.');
    if (parsed.length > 300) return toast('한 번에 300줄까지 불러올 수 있어요. 나눠서 붙여 넣으세요.');
    bulk = parsed.map(src => ({ src, book: { copies: 1 }, found: false, looked: false, status: 'wait', target: null, check: false }));
    bulk.forEach(r => mergeApi(r, null));
    // 제목·작가가 이미 서재에 있는 줄은 조회하지 않음
    bulk.forEach((r, i) => { classify(i); if (r.status === 'dup') r.looked = true; });
    $('#bulk-area').classList.remove('hidden');
    $('#csv-preview').disabled = true;
    renderBulk();
    await lookupRows(bulk.map((r, i) => i).filter(i => bulk[i].status === 'wait'));
    $('#csv-preview').disabled = false;
  };

  $('#bulk-list').addEventListener('click', e => {
    const li = e.target.closest('li'); if (!li) return;
    const i = Number(li.dataset.i);
    if (e.target.matches('input[type=checkbox]')) { bulk[i].check = e.target.checked; renderBulk(); return; }
    openBulkEdit(i);
  });

  function openBulkEdit(i) {
    const r = bulk[i], b = r.book;
    const field = (name, label, extra = '') => `<label>${label}<input name="${name}" value="${esc(b[name] ?? '')}" ${extra}></label>`;
    $('#detail-content').innerHTML = `
      <h2>${i + 1}번째 줄 고치기</h2>
      ${r.src.note ? `<p class="muted small">메모: ${esc(r.src.note)}</p>` : ''}
      <form id="bulk-edit" class="form">
        ${field('title', '제목 *')}${field('author', '작가')}${field('publisher', '출판사')}
        <div class="row"><label class="grow">시리즈<input name="series" value="${esc(b.series)}"></label>
          <label class="narrow">번호<input name="series_no" inputmode="numeric" value="${esc(b.series_no)}"></label></div>
        ${field('category', '카테고리', 'list="category-options"')}
        <div class="row"><label class="grow">ISBN<input name="isbn13" inputmode="numeric" value="${esc(b.isbn13)}"></label>
          <label class="narrow">권수<input name="copies" inputmode="numeric" value="${esc(b.copies || 1)}"></label></div>
        <button type="submit" class="primary">적용</button>
        <button type="button" id="bulk-relookup" class="secondary">이 내용으로 다시 찾기</button>
      </form>`;
    $('#detail').classList.remove('hidden');
    const f = $('#bulk-edit');
    const apply = () => {
      const v = Object.fromEntries(new FormData(f).entries());
      if (!v.title.trim()) { toast('제목은 비울 수 없어요'); return false; }
      if (v.category !== b.category) b.category_source = v.category ? 'manual' : '';
      Object.assign(b, v, { isbn13: isbnDigits(v.isbn13), copies: Number(v.copies) || 1 });
      r.src = { ...r.src, title: b.title, author: b.author, publisher: b.publisher, series: b.series, series_no: b.series_no };
      r.edited = true; r.looked = true;
      return true;
    };
    f.addEventListener('submit', e => {
      e.preventDefault();
      if (!apply()) return;
      bulk.forEach((x, j) => { if (x.looked) classify(j); });
      r.check = r.status !== 'dup';
      closeDetail(); renderBulk();
    });
    $('#bulk-relookup').onclick = async () => {
      if (!apply()) return;
      const btn = $('#bulk-relookup'); btn.disabled = true; btn.textContent = '찾는 중…';
      try {
        let found = null;
        if (b.isbn13) { const res = await api('lookupIsbn', { isbn: b.isbn13 }); if (res.found) found = res.book; }
        if (!found) { const { results } = await api('searchBook', { items: [{ title: b.title, author: b.author, publisher: b.publisher }] }); if (results[0].found) found = results[0].book; }
        r.edited = false; r.found = !!found;
        const keepCopies = b.copies;
        mergeApi(r, found); b.copies = keepCopies;
        bulk.forEach((x, j) => { if (x.looked) classify(j); });
        r.check = r.status !== 'dup';
        renderBulk(); openBulkEdit(i);
        toast(found ? '찾았어요. 확인 후 적용을 누르세요.' : '이번에도 못 찾았어요. 직접 고쳐 주세요.');
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = '이 내용으로 다시 찾기'; }
    };
  }

  $('#bulk-save').onclick = async () => {
    const sel = bulk.map((r, i) => i).filter(i => bulk[i].check);
    if (!sel.length) return;
    // 새 책 목록과, 기존 책에 더할 권수 계산
    const newIdx = sel.filter(i => !bulk[i].target);
    const toAdd = new Map(newIdx.map(i => [i, { ...bulk[i].book, copies: Number(bulk[i].book.copies) || 1, added_by: settings.user || '' }]));
    const incExisting = new Map();
    sel.filter(i => bulk[i].target).forEach(i => {
      let t = bulk[i].target;
      while (t && t.type === 'row') {           // CSV 안의 중복 → 그 앞줄을 따라감
        if (toAdd.has(t.idx)) { toAdd.get(t.idx).copies += 1; t = null; break; }
        if (!bulk[t.idx].target) {                // 앞줄이 새 책인데 체크 해제됨 → 이 줄을 새 책으로 추가
          toAdd.set(i, { ...bulk[i].book, copies: Number(bulk[i].book.copies) || 1, added_by: settings.user || '' });
          t = null; break;
        }
        t = bulk[t.idx].target;
      }
      if (t && t.type === 'existing') incExisting.set(t.id, (incExisting.get(t.id) || 0) + 1);
    });
    const parts = [];
    if (toAdd.size) parts.push(`새 책 ${toAdd.size}종 추가`);
    if (incExisting.size) parts.push(`이미 있는 ${incExisting.size}종 권수 늘리기`);
    if (!parts.length) return toast('저장할 내용이 없어요');
    if (!confirm(parts.join(', ') + '\n저장할까요?')) return;

    const btn = $('#bulk-save'); btn.disabled = true;
    try {
      const list = [...toAdd.values()].map(b => { const o = { ...b }; delete o.category_path; return o; });
      for (let k = 0; k < list.length; k += 100) {
        btn.textContent = `저장 중… ${Math.min(k + 100, list.length)} / ${list.length}`;
        const { books: saved } = await api('bulkAdd', { books: list.slice(k, k + 100) });
        books.push(...saved);
      }
      for (const [id, n] of incExisting) {
        const ex = books.find(x => x.id === id); if (!ex) continue;
        const { book } = await api('update', { id, fields: { copies: (Number(ex.copies) || 1) + n } });
        Object.assign(ex, book);
      }
      save(LS.books, books); renderAll();
      toast(`저장했어요: ${parts.join(', ')}`);
      bulk = []; $('#bulk-area').classList.add('hidden'); $('#csv-input').value = ''; localStorage.removeItem(LS_DRAFT);
      window.scrollTo(0, 0);
    } catch (e) {
      toast('저장 실패: ' + e.message + ' (목록 새로고침 후 다시 확인하세요)');
      btn.disabled = false; renderBulk();
    }
  };

  $('#bulk-reset').onclick = () => {
    if (bulk.length && !confirm('미리보기를 지우고 새로 붙여 넣을까요?')) return;
    bulk = []; $('#bulk-area').classList.add('hidden'); $('#csv-input').value = ''; localStorage.removeItem(LS_DRAFT); $('#csv-input').focus();
  };

  // ---------- 책 상세 수정 (7단계) ----------
  function openEdit(id) {
    const b = books.find(x => x.id === id); if (!b) return;
    const inp = (name, label, extra = '') => `<label>${label}<input name="${name}" value="${esc(b[name] ?? '')}" ${extra}></label>`;
    $('#detail-content').innerHTML = `
      <button type="button" class="back" id="edit-back">‹ 돌아가기</button>
      <h2 class="list-title">책 정보 수정</h2>
      <form id="edit-form" class="form">
        ${inp('title', '제목 *')}${inp('author', '작가', 'placeholder="여러 명은 \' · \'로 구분"')}${inp('publisher', '출판사')}
        <div class="row"><label class="grow">시리즈<input name="series" value="${esc(b.series)}"></label>
          <label class="narrow">번호<input name="series_no" inputmode="numeric" value="${esc(b.series_no)}"></label></div>
        ${inp('category', '카테고리', 'list="category-options"')}
        <div class="row"><label class="grow">ISBN<input name="isbn13" inputmode="numeric" value="${esc(b.isbn13)}"></label>
          <label class="narrow">권수<input name="copies" inputmode="numeric" value="${esc(b.copies || 1)}"></label></div>
        ${inp('cover_url', '표지 주소', 'autocapitalize="off"')}
        <button type="submit" class="primary">저장</button>
      </form>`;
    $('#detail').classList.remove('hidden');
    $('.sheet-body').scrollTop = 0;
    $('#edit-back').onclick = () => openDetail(id, !!listReturn);
    const f = $('#edit-form');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f).entries());
      if (!v.title.trim()) return toast('제목은 비울 수 없어요');
      const fields = {};
      ['title', 'author', 'publisher', 'series', 'category', 'cover_url'].forEach(k => {
        const nv = v[k].trim(); if (nv !== String(b[k] ?? '')) fields[k] = nv;
      });
      const no = v.series_no.replace(/[^0-9]/g, ''); if (no !== String(b.series_no ?? '')) fields.series_no = no;
      const isbn = isbnDigits(v.isbn13); if (isbn !== String(b.isbn13 ?? '')) fields.isbn13 = isbn;
      const copies = Math.max(1, Number(v.copies) || 1); if (copies !== (Number(b.copies) || 1)) fields.copies = copies;
      if ('category' in fields) fields.category_source = fields.category ? 'manual' : '';
      if (!Object.keys(fields).length) return openDetail(id, !!listReturn);
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const { book } = await api('update', { id, fields });
        Object.assign(b, book); save(LS.books, books); renderAll();
        toast('저장했어요'); openDetail(id, !!listReturn);
      } catch (err) { toast(err.message); btn.disabled = false; }
    });
  }

  // ---------- 카테고리 관리 (7단계) ----------
  function renderCategoryAdmin() {
    const rows = groupCount('category');
    const named = rows.filter(r => r.name !== '미분류').sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const none = rows.find(r => r.name === '미분류');
    const li = (r) => `<li data-cat="${esc(r.name)}" class="${r.name === '미분류' ? 'none' : ''}"><span class="name">${esc(r.name)}</span>
      <span class="num">${r.copies}권 · ${r.titles}종</span><span class="chev">›</span></li>`;
    $('#cat-list').innerHTML = (none ? li(none) : '') + named.map(li).join('')
      || '<li class="empty muted">아직 카테고리가 없어요</li>';
  }
  $('#cat-list').addEventListener('click', e => {
    const li = e.target.closest('li[data-cat]'); if (!li) return;
    li.dataset.cat === '미분류' ? openUncategorized() : openCategory(li.dataset.cat);
  });

  function openCategory(name) {
    listReturn = null;
    const others = groupCount('category').filter(r => r.name !== name && r.name !== '미분류')
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const mine = books.filter(b => b.category === name);
    $('#detail-content').innerHTML = `
      <p class="muted small">카테고리</p>
      <h2 class="list-title">${esc(name)}</h2>
      <p class="muted">${totalCopies(mine)}권 · ${mine.length}종</p>
      <form id="cat-rename" class="form">
        <label>새 이름<input name="to" value="${esc(name)}" autocomplete="off"></label>
        <button type="submit" class="primary">이름 바꾸기</button>
      </form>
      ${others.length ? `<label class="form-label">다른 카테고리에 합치기
        <select id="cat-merge-to"><option value="">합칠 카테고리 선택</option>
          ${others.map(o => `<option value="${esc(o.name)}">${esc(o.name)} (${o.copies}권)</option>`).join('')}</select></label>
        <button type="button" id="cat-merge" class="secondary">합치기</button>` : ''}
      <button type="button" id="cat-books" class="secondary">이 카테고리 책 보기</button>`;
    $('#detail').classList.remove('hidden');
    $('.sheet-body').scrollTop = 0;
    $('#cat-books').onclick = () => openList('category', name);
    $('#cat-rename').addEventListener('submit', e => {
      e.preventDefault();
      const to = e.target.to.value.trim();
      if (!to || to === name) return toast('새 이름을 입력하세요');
      if (to === '미분류') return toast("'미분류'는 이름으로 쓸 수 없어요");
      const exists = books.some(b => b.category === to);
      changeCategory(name, to, exists
        ? `'${to}' 카테고리가 이미 있어요. '${name}'의 ${mine.length}종을 '${to}'에 합칠까요?`
        : `'${name}'을(를) '${to}'(으)로 바꿀까요? (${mine.length}종)`);
    });
    if (others.length) $('#cat-merge').onclick = () => {
      const to = $('#cat-merge-to').value;
      if (!to) return toast('합칠 카테고리를 고르세요');
      changeCategory(name, to, `'${name}'의 ${mine.length}종을 '${to}'에 합칠까요?\n합친 뒤에는 '${name}' 카테고리가 없어집니다.`);
    };
  }

  async function changeCategory(from, to, question) {
    if (!confirm(question)) return;
    const exists = books.some(b => b.category === to);
    try {
      const { changed } = await api(exists ? 'mergeCategory' : 'renameCategory', { from, to });
      books.forEach(b => { if (b.category === from) { b.category = to; b.category_source = 'manual'; } });
      save(LS.books, books); renderAll(); closeDetail();
      toast(`${changed}종을 '${to}'(으)로 옮겼어요`);
    } catch (e) { toast(e.message); }
  }

  /** 미분류 책마다 카테고리를 바로 넣는 화면 */
  function openUncategorized() {
    listReturn = null;
    const list = books.filter(b => !b.category).sort((a, b) => (a.publisher || '').localeCompare(b.publisher || '', 'ko') || a.title.localeCompare(b.title, 'ko'));
    $('#detail-content').innerHTML = `
      <p class="muted small">카테고리</p>
      <h2 class="list-title">미분류 정리</h2>
      <p class="muted">${list.length}종 · 칸에 카테고리를 입력하거나 목록에서 고르면 바로 저장돼요.</p>
      <ul class="uncat-list">${list.map(b => `
        <li data-id="${esc(b.id)}"><div class="info"><div class="title">${esc(b.title)}</div>
          <div class="meta">${esc(b.author)}${b.publisher ? ' · ' + esc(b.publisher) : ''}${b.series ? ' · ' + esc(b.series) : ''}</div></div>
          <input class="uncat-input" list="category-options" placeholder="카테고리" autocomplete="off"><span class="saved"></span></li>`).join('')}
      </ul>`;
    $('#detail').classList.remove('hidden');
    $('.sheet-body').scrollTop = 0;
    $('.uncat-list').addEventListener('change', async e => {
      if (!e.target.matches('.uncat-input')) return;
      const li = e.target.closest('li'), id = li.dataset.id, cat = e.target.value.trim();
      if (!cat) return;
      const mark = li.querySelector('.saved'); mark.textContent = '…';
      try {
        const { book } = await api('update', { id, fields: { category: cat, category_source: 'manual' } });
        const b = books.find(x => x.id === id); Object.assign(b, book); save(LS.books, books);
        renderHome(); renderCategoryOptions(); renderCategoryAdmin();
        mark.textContent = '✓'; li.classList.add('done');
      } catch (err) { mark.textContent = '!'; toast(err.message); }
    });
  }

  // ---------- CSV 내보내기 (백업) ----------
  $('#export-btn').onclick = async () => {
    if (!books.length) return toast('내보낼 책이 없어요');
    const cols = ['id', 'isbn13', 'title', 'author', 'publisher', 'series', 'series_no', 'category', 'category_source', 'cover_url', 'copies', 'added_at', 'added_by', 'location'];
    const cell = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const csv = '\uFEFF' + [cols.join(','), ...books.map(b => cols.map(c => cell(b[c])).join(','))].join('\r\n');
    const name = `library-${new Date().toISOString().slice(0, 10)}.csv`;
    const file = new File([csv], name, { type: 'text/csv' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };

  // ---------- 시작 ----------
  renderAll();
  if (!settings.key || !apiUrl()) { showTab('settings'); setStatus('처음 한 번 사용자 이름과 접속 키를 입력하세요.'); }
  else refresh(false);
})();
