/**
 * 우리 집 서재 앱 - Apps Script 백엔드 (1~7단계: list / add / update / delete / lookupIsbn / searchBook / bulkAdd / renameCategory / mergeCategory / bulkDelete)
 *
 * 이 코드는 구글 시트의 [확장 프로그램 > Apps Script]에 붙여 넣어 사용합니다.
 * 접속 키와 API 키는 코드에 쓰지 말고 [프로젝트 설정 > 스크립트 속성]에 저장하세요.
 *   - ACCESS_KEY     : 두 사람이 앱 설정에 입력할 공용 접속 키
 *   - KAKAO_REST_KEY : 카카오 REST API 키 (책 검색: 제목·작가·출판사·표지)
 *   - NL_CERT_KEY    : 국립중앙도서관 ISBN 서지정보 API 인증키 (카테고리(KDC)·시리즈 번호)
 *   둘 중 하나만 있어도 동작하고, 둘 다 있으면 서로 빈 곳을 채웁니다.
 *   (알라딘 Open API는 2026-10-30에 서비스가 종료되어 쓰지 않습니다.)
 */

const SHEET_NAME = 'books';
const HEADERS = [
  'id', 'isbn13', 'title', 'author', 'publisher', 'series', 'series_no',
  'category', 'category_source', 'cover_url', 'copies', 'added_at', 'added_by', 'location'
];
const NUMBER_FIELDS = ['series_no', 'copies'];

/** 브라우저 주소창에서 열었을 때 동작 확인용 */
function doGet() {
  return json_({ ok: true, message: '서재 API가 동작 중입니다.' });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const accessKey = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
    if (!accessKey) return json_({ ok: false, error: '스크립트 속성에 ACCESS_KEY가 없습니다.' });
    if (req.key !== accessKey) return json_({ ok: false, error: '접속 키가 맞지 않습니다.' });

    switch (req.action) {
      case 'list':   return json_({ ok: true, books: listBooks_() });
      case 'add':    return json_({ ok: true, book: withLock_(() => addBook_(req.book, req.user)) });
      case 'update': return json_({ ok: true, book: withLock_(() => updateBook_(req.id, req.fields)) });
      case 'delete': return json_({ ok: true, id: withLock_(() => deleteBook_(req.id)) });
      case 'bulkDelete': return json_({ ok: true, ids: withLock_(() => bulkDelete_(req.ids)) });
      case 'lookupIsbn': return json_(Object.assign({ ok: true }, lookupIsbn_(req.isbn)));
      case 'searchBook': return json_({ ok: true, results: searchBooks_(req.items || [req]) });
      case 'bulkAdd':    return json_({ ok: true, books: withLock_(() => bulkAdd_(req.books, req.user)) });
      case 'renameCategory':
      case 'mergeCategory': return json_({ ok: true, changed: withLock_(() => changeCategory_(req.from, req.to)) });
      default:       return json_({ ok: false, error: '알 수 없는 요청입니다: ' + req.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/** 편집기에서 한 번 실행하면 books 탭과 머리글 줄을 만듭니다. */
function setup() {
  getSheet_();
}

// ---------- 내부 함수 ----------

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    // ISBN·날짜가 숫자/날짜로 바뀌지 않도록 모든 칸을 텍스트 서식으로
    sheet.getRange(1, 1, sheet.getMaxRows(), HEADERS.length).setNumberFormat('@');
  }
  return sheet;
}

function readAll_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getDisplayValues();
}

function rowToBook_(row) {
  const book = {};
  HEADERS.forEach((h, i) => {
    let v = row[i];
    if (NUMBER_FIELDS.indexOf(h) >= 0) v = v === '' ? '' : Number(v);
    book[h] = v;
  });
  if (!book.copies) book.copies = 1;
  return book;
}

function bookToRow_(book) {
  return HEADERS.map(h => (book[h] === undefined || book[h] === null) ? '' : String(book[h]));
}

function listBooks_() {
  return readAll_(getSheet_()).filter(r => r[0] !== '').map(rowToBook_);
}

function today_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}

function newId_(rows) {
  const prefix = 'b_' + today_().replace(/-/g, '') + '_';
  let max = 0;
  rows.forEach(r => {
    if (String(r[0]).indexOf(prefix) === 0) max = Math.max(max, Number(String(r[0]).slice(prefix.length)) || 0);
  });
  return prefix + ('00' + (max + 1)).slice(-3);
}

function addBook_(input, user) {
  if (!input || !String(input.title || '').trim()) throw new Error('제목은 꼭 입력해야 합니다.');
  const sheet = getSheet_();
  const rows = readAll_(sheet);
  const book = {};
  HEADERS.forEach(h => { book[h] = input[h] === undefined ? '' : input[h]; });
  book.id = newId_(rows);
  book.title = String(book.title).trim();
  book.isbn13 = String(book.isbn13 || '').replace(/[^0-9]/g, '');
  book.copies = Number(book.copies) || 1;
  book.category_source = book.category_source || (book.category ? 'manual' : '');
  book.added_at = book.added_at || today_();
  book.added_by = book.added_by || user || '';
  const range = sheet.getRange(sheet.getLastRow() + 1, 1, 1, HEADERS.length);
  range.setNumberFormat('@').setValues([bookToRow_(book)]);
  return rowToBook_(bookToRow_(book));
}

function findRow_(rows, id) {
  for (let i = 0; i < rows.length; i++) if (rows[i][0] === id) return i + 2; // 시트 행 번호
  throw new Error('해당 책을 찾을 수 없습니다: ' + id);
}

function updateBook_(id, fields) {
  const sheet = getSheet_();
  const rows = readAll_(sheet);
  const rowNum = findRow_(rows, id);
  const book = rowToBook_(rows[rowNum - 2]);
  Object.keys(fields || {}).forEach(k => {
    if (k !== 'id' && HEADERS.indexOf(k) >= 0) book[k] = fields[k];
  });
  if (!String(book.title).trim()) throw new Error('제목은 비울 수 없습니다.');
  sheet.getRange(rowNum, 1, 1, HEADERS.length).setNumberFormat('@').setValues([bookToRow_(book)]);
  return rowToBook_(bookToRow_(book));
}

function deleteBook_(id) {
  const sheet = getSheet_();
  sheet.deleteRow(findRow_(readAll_(sheet), id));
  return id;
}

// ---------- 도서 API (4단계) ----------

/**
 * 편집기에서 한 번 실행하세요. 외부 API 호출 권한을 승인하고, 키가 동작하는지 확인합니다.
 * 결과는 아래 [실행 로그]에 나옵니다.
 */
function testLookup() {
  Logger.log(JSON.stringify(lookupIsbn_('9788936433598'), null, 2)); // 한강, 『채식주의자』(창비)
}

function lookupIsbn_(raw) {
  const isbn = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (isbn.length !== 13 && isbn.length !== 10) throw new Error('ISBN은 10자리 또는 13자리여야 합니다.');
  const props = PropertiesService.getScriptProperties();
  const kakaoKey = props.getProperty('KAKAO_REST_KEY');
  const nlKey = props.getProperty('NL_CERT_KEY');
  if (!kakaoKey && !nlKey) throw new Error('스크립트 속성에 KAKAO_REST_KEY 또는 NL_CERT_KEY가 필요합니다.');

  const errors = [];
  const tryLookup = (fn, key) => {
    if (!key) return null;
    try { return fn(isbn, key); } catch (e) { errors.push(String(e.message || e)); return null; }
  };
  const kakao = tryLookup(kakaoLookup_, kakaoKey);
  const nl = tryLookup(nlLookup_, nlKey);
  if (!kakao && !nl) {
    if (errors.length) throw new Error(errors.join(' / '));
    return { found: false, isbn13: isbn.length === 13 ? isbn : '' };
  }

  // 제목·작가·출판사·표지는 카카오 우선(깔끔함), 시리즈·카테고리는 국립중앙도서관 우선
  const a = kakao || {}, b = nl || {};
  const pick = (x, y) => (x !== undefined && x !== '' ? x : (y !== undefined ? y : ''));
  const book = {
    isbn13: pick(a.isbn13, b.isbn13) || (isbn.length === 13 ? isbn : ''),
    title: pick(a.title, b.title),
    author: pick(a.author, b.author),
    publisher: pick(a.publisher, b.publisher),
    series: pick(b.series, a.series),
    series_no: pick(b.series_no, a.series_no),
    category: pick(b.category, a.category),
    category_path: pick(b.category_path, a.category_path),
    category_source: pick(b.category, a.category) ? 'api' : '',
    cover_url: pick(a.cover_url, b.cover_url)
  };
  return { found: true, source: [kakao && 'kakao', nl && 'nl'].filter(Boolean).join('+'), book: book };
}

function fetchJson_(url, headers) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: headers || {} });
  const code = res.getResponseCode();
  const text = res.getContentText().trim();
  if (code === 401 || code === 403) throw new Error('키가 올바르지 않거나 사용 설정이 안 되어 있습니다 (' + code + ')');
  if (code !== 200) throw new Error('도서 API 오류 (' + code + ')');
  return JSON.parse(text);
}

/** 카카오 책 검색(ISBN) — 분류 정보는 주지 않음 */
function kakaoLookup_(isbn, restKey) {
  const url = 'https://dapi.kakao.com/v3/search/book?target=isbn&size=1&query=' + isbn;
  const data = fetchJson_(url, { Authorization: 'KakaoAK ' + restKey });
  const d = data.documents && data.documents[0];
  return d ? kakaoDocToBook_(d) : null;
}

function kakaoDocToBook_(d) {
  const isbns = String(d.isbn || '').split(/\s+/);
  return {
    isbn13: isbns.filter(x => x.length === 13)[0] || '',
    title: cleanTitle_(d.title),
    author: cleanAuthors_((d.authors || []).join(', ')),
    publisher: d.publisher || '',
    cover_url: d.thumbnail || ''
  };
}

/** 국립중앙도서관 ISBN 서지정보 — KDC 분류와 시리즈 번호를 줌 */
function nlLookup_(isbn, certKey) {
  const url = 'https://www.nl.go.kr/seoji/SearchApi.do?cert_key=' + encodeURIComponent(certKey)
    + '&result_style=json&page_no=1&page_size=1&isbn=' + isbn;
  return nlDataToBook_(fetchJson_(url));
}

function nlDataToBook_(data) {
  if (data.ERR_CODE || data.RESULT === 'ERROR') throw new Error('국립중앙도서관 오류: ' + (data.ERR_MESSAGE || data.ERR_CODE));
  const d = data.docs && data.docs[0];
  if (!d) return null;
  const kdc = String(d.KDC || '').trim();
  return {
    isbn13: d.EA_ISBN || '',
    title: cleanTitle_(d.TITLE),
    author: cleanAuthors_(d.AUTHOR),
    publisher: d.PUBLISHER || '',
    series: d.SERIES_TITLE || '',
    series_no: Number(String(d.SERIES_NO || '').replace(/[^0-9]/g, '')) || '',
    category: kdcName_(kdc),
    category_path: kdc ? 'KDC ' + kdc : '',
    cover_url: d.TITLE_URL || ''
  };
}

/** KDC 번호 → 카테고리 이름. 문학(8xx)은 나라·장르까지, 나머지는 큰 분류 */
function kdcName_(kdc) {
  const m = String(kdc || '').match(/^(\d)(\d)?(\d)?/);
  if (!m) return '';
  const main = ['총류', '철학', '종교', '사회과학', '자연과학', '기술과학', '예술', '언어', '문학', '역사'][Number(m[1])];
  if (m[1] !== '8' || m[2] === undefined) return main;
  const nation = ['', '한국', '중국', '일본', '영미', '독일', '프랑스', '스페인', '이탈리아', '기타'][Number(m[2])];
  if (!nation) return '문학';
  const genre = { '1': '시', '2': '희곡', '3': '소설', '4': '수필', '5': '연설', '6': '일기·서간', '7': '풍자', '8': '르포·기타' }[m[3]];
  return nation + (genre || '문학');
}

// ---------- CSV 일괄 등록 (5단계) ----------

/**
 * 제목·작가(·출판사)로 카카오에서 가장 맞는 책을 찾습니다. 여러 권을 한 번에 받아 병렬로 조회합니다.
 * items: [{ title, author, publisher }]  →  [{ found, book }]
 */
function searchBooks_(items) {
  items = (items || []).slice(0, 50);
  const props = PropertiesService.getScriptProperties();
  const kakaoKey = props.getProperty('KAKAO_REST_KEY');
  const nlKey = props.getProperty('NL_CERT_KEY');
  if (!kakaoKey) throw new Error('스크립트 속성에 KAKAO_REST_KEY가 없습니다.');
  const headers = { Authorization: 'KakaoAK ' + kakaoKey };
  const kakaoReq = q => ({ url: 'https://dapi.kakao.com/v3/search/book?size=10&query=' + encodeURIComponent(q), headers: headers, muteHttpExceptions: true });
  const kakaoTitleReq = q => ({ url: 'https://dapi.kakao.com/v3/search/book?size=10&target=title&query=' + encodeURIComponent(q), headers: headers, muteHttpExceptions: true });
  const firstAuthor = a => String(a || '').split(/[·,]/)[0].trim();

  const results = items.map(() => ({ found: false }));
  // 1차: '제목 작가'로 검색, 2차(못 찾은 것만): 제목만으로 검색
  const passes = [
    it => kakaoReq((String(it.title || '') + ' ' + firstAuthor(it.author)).trim()),
    it => kakaoTitleReq(String(it.title || '').trim())
  ];
  passes.forEach((makeReq, pass) => {
    const idx = items.map((it, i) => i).filter(i => !results[i].found && String(items[i].title || '').trim());
    if (pass === 1) { for (let k = idx.length - 1; k >= 0; k--) if (!firstAuthor(items[idx[k]].author)) idx.splice(k, 1); }
    if (!idx.length) return;
    const responses = UrlFetchApp.fetchAll(idx.map(i => makeReq(items[i])));
    responses.forEach((res, k) => {
      const code = res.getResponseCode();
      if (code === 401 || code === 403) throw new Error('카카오 키가 올바르지 않습니다 (' + code + ')');
      if (code !== 200) return;
      const docs = (JSON.parse(res.getContentText()).documents || []);
      const best = bestMatch_(items[idx[k]], docs);
      if (best) results[idx[k]] = { found: true, book: best };
    });
  });

  // 국립중앙도서관 키가 있으면 찾은 책의 카테고리·시리즈를 ISBN으로 보충
  if (nlKey) {
    const idx = results.map((r, i) => i).filter(i => results[i].found && results[i].book.isbn13);
    if (idx.length) {
      const responses = UrlFetchApp.fetchAll(idx.map(i => ({
        url: 'https://www.nl.go.kr/seoji/SearchApi.do?cert_key=' + encodeURIComponent(nlKey)
          + '&result_style=json&page_no=1&page_size=1&isbn=' + results[i].book.isbn13,
        muteHttpExceptions: true
      })));
      responses.forEach((res, k) => {
        try {
          const nl = nlDataToBook_(JSON.parse(res.getContentText()));
          if (!nl) return;
          const b = results[idx[k]].book;
          ['series', 'series_no', 'category', 'category_path'].forEach(f => { if (nl[f] !== '' && nl[f] !== undefined) b[f] = nl[f]; });
          if (b.category) b.category_source = 'api';
        } catch (e) {}
      });
    }
  }
  return results;
}

/** 카카오 결과 중 CSV 줄과 가장 맞는 책. 제목이 맞지 않으면 고르지 않습니다. */
function bestMatch_(item, docs) {
  const n = x => String(x || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const want = n(item.title);
  const wantAuthors = String(item.author || '').split(/[·,]/).map(n).filter(String);
  const wantPub = n(item.publisher);
  let best = null, bestScore = 0;
  docs.forEach(d => {
    const b = kakaoDocToBook_(d);
    const t = n(b.title);
    let score = 0;
    if (t === want) score = 3;
    else if (want.length >= 2 && (t.indexOf(want) >= 0 || want.indexOf(t) >= 0)) score = 2;
    else return;
    const authors = (d.authors || []).map(n);
    if (wantAuthors.length) {
      if (wantAuthors.some(w => authors.some(a => a.indexOf(w) >= 0 || w.indexOf(a) >= 0))) score += 2;
      else score -= 2;
    }
    if (wantPub && n(b.publisher) && (n(b.publisher).indexOf(wantPub) >= 0 || wantPub.indexOf(n(b.publisher)) >= 0)) score += 1;
    if (score > bestScore) { best = b; bestScore = score; }
  });
  return bestScore >= 3 ? best : null;
}

/** 확인을 마친 여러 권을 한 번에 시트에 추가합니다. */
function bulkAdd_(list, user) {
  if (!list || !list.length) throw new Error('저장할 책이 없습니다.');
  if (list.length > 300) throw new Error('한 번에 300권까지 저장할 수 있습니다.');
  const sheet = getSheet_();
  const rows = readAll_(sheet);
  const today = today_();
  const prefix = 'b_' + today.replace(/-/g, '') + '_';
  let max = 0;
  rows.forEach(r => { if (String(r[0]).indexOf(prefix) === 0) max = Math.max(max, Number(String(r[0]).slice(prefix.length)) || 0); });
  const saved = list.map(input => {
    if (!String(input.title || '').trim()) throw new Error('제목이 빈 줄이 있습니다.');
    const book = {};
    HEADERS.forEach(h => { book[h] = input[h] === undefined ? '' : input[h]; });
    max += 1;
    book.id = prefix + ('00' + max).slice(-3);
    book.title = String(book.title).trim();
    book.isbn13 = String(book.isbn13 || '').replace(/[^0-9]/g, '');
    book.copies = Number(book.copies) || 1;
    book.category_source = book.category_source || (book.category ? 'manual' : '');
    book.added_at = book.added_at || today;
    book.added_by = book.added_by || user || '';
    return book;
  });
  const values = saved.map(bookToRow_);
  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, HEADERS.length).setNumberFormat('@').setValues(values);
  return values.map(rowToBook_);
}

// ---------- 카테고리 관리 (7단계) ----------

/**
 * 카테고리 이름 바꾸기·합치기. from 카테고리의 책 전체를 to로 바꿉니다.
 * to가 이미 있는 카테고리면 합치기, 없으면 이름 바꾸기와 같습니다.
 */
function changeCategory_(from, to) {
  from = String(from || '').trim(); to = String(to || '').trim();
  if (!from) throw new Error('바꿀 카테고리를 고르세요.');
  if (!to) throw new Error('새 카테고리 이름을 입력하세요.');
  if (from === to) return 0;
  const sheet = getSheet_();
  const rows = readAll_(sheet);
  if (!rows.length) return 0;
  const ci = HEADERS.indexOf('category'), si = HEADERS.indexOf('category_source');
  let changed = 0;
  const cats = rows.map(r => {
    if (r[ci] === from) { changed++; return [to, 'manual']; }
    return [r[ci], r[si]];
  });
  if (changed) sheet.getRange(2, ci + 1, cats.length, 2).setNumberFormat('@').setValues(cats);
  return changed;
}

/** '제목 - 부제', '제목 : 부제'(국립중앙도서관 표기)에서 부제를 뗍니다. */
function cleanTitle_(t) {
  return String(t || '').split(/\s[-:=]\s/)[0].trim();
}

/** '이제니 (지은이), 홍길동 (옮긴이)' → '이제니'. 엮은이는 포함, 옮긴이·감수·해설 등은 제외 */
function cleanAuthors_(a) {
  const skip = /(옮긴이|옮김|역자|번역|감수|해설|그림|사진|일러스트)/;
  const names = [];
  String(a || '').split(/[,;]/).forEach(part => {
    part = part.trim();
    if (!part || skip.test(part)) return;
    // 역할 표기는 괄호 안에 오거나 이름 뒤에 띄어 쓴다(국립중앙도서관 '홍길동 지음'). 이름 자체는 건드리지 않음
    const name = /\(/.test(part)
      ? part.replace(/\([^)]*\)/g, '').trim()
      : part.replace(/\s+(지은이|지음|저자|글|엮은이|엮음|편저|편|저|외)$/, '').trim();
    if (name && names.indexOf(name) < 0) names.push(name);
  });
  return names.join(' · ');
}

/** 여러 권을 한 번에 삭제. 붙어 있는 줄은 묶어서 아래쪽부터 지웁니다. 지운 id 목록을 돌려줍니다. */
function bulkDelete_(ids) {
  const want = {};
  (ids || []).forEach(id => { if (id) want[String(id)] = true; });
  if (!Object.keys(want).length) throw new Error('삭제할 책을 고르세요.');
  const sheet = getSheet_();
  const rows = readAll_(sheet);
  const rowNums = [];
  rows.forEach((r, i) => { if (want[r[0]]) rowNums.push(i + 2); });
  for (let k = rowNums.length - 1; k >= 0;) {
    let end = rowNums[k], start = end;
    while (k > 0 && rowNums[k - 1] === start - 1) { k--; start--; }
    sheet.deleteRows(start, end - start + 1);
    k--;
  }
  return rows.filter(r => want[r[0]]).map(r => r[0]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
