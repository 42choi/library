/**
 * 우리 집 서재 앱 - Apps Script 백엔드 (1~4단계: list / add / update / delete / lookupIsbn)
 *
 * 이 코드는 구글 시트의 [확장 프로그램 > Apps Script]에 붙여 넣어 사용합니다.
 * 접속 키와 API 키는 코드에 쓰지 말고 [프로젝트 설정 > 스크립트 속성]에 저장하세요.
 *   - ACCESS_KEY     : 두 사람이 앱 설정에 입력할 공용 접속 키
 *   - ALADIN_TTB_KEY : 알라딘 Open API TTB 키 (4단계, 바코드 조회)
 *   - NL_CERT_KEY    : 국립중앙도서관 ISBN 서지정보 API 인증키 (선택, 알라딘에 없는 책 보조 조회)
 *   - CATEGORY_DEPTH : (선택) 알라딘 분류 경로 중 몇 번째 단계를 카테고리로 쓸지. 기본 3
 *                      예) 국내도서>시/에세이>한국시>현대시 → 3이면 '한국시'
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
      case 'lookupIsbn': return json_(Object.assign({ ok: true }, lookupIsbn_(req.isbn)));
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
 * 편집기에서 한 번 실행하세요. 외부 API 호출 권한을 승인하고, TTB 키가 동작하는지 확인합니다.
 * 결과는 아래 [실행 로그]에 나옵니다.
 */
function testLookup() {
  Logger.log(JSON.stringify(lookupIsbn_('9788936433598'), null, 2)); // 한강, 『채식주의자』(창비)
}

function lookupIsbn_(raw) {
  const isbn = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (isbn.length !== 13 && isbn.length !== 10) throw new Error('ISBN은 10자리 또는 13자리여야 합니다.');
  const props = PropertiesService.getScriptProperties();
  const ttbKey = props.getProperty('ALADIN_TTB_KEY');
  const nlKey = props.getProperty('NL_CERT_KEY');
  if (!ttbKey) throw new Error('스크립트 속성에 ALADIN_TTB_KEY가 없습니다.');

  let book = aladinLookup_(isbn, ttbKey);
  let source = 'aladin';
  if (!book && nlKey) { book = nlLookup_(isbn, nlKey); source = 'nl'; }
  if (!book) return { found: false, isbn13: isbn.length === 13 ? isbn : '' };

  // 알라딘은 시리즈 번호를 주지 않으므로, 국립중앙도서관 키가 있으면 번호만 보충
  if (source === 'aladin' && book.series && !book.series_no && nlKey) {
    try { const nl = nlLookup_(isbn, nlKey); if (nl && nl.series_no) book.series_no = nl.series_no; } catch (e) {}
  }
  return { found: true, source: source, book: book };
}

function fetchJson_(url) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  const text = res.getContentText().trim().replace(/;\s*$/, '');
  if (res.getResponseCode() !== 200) throw new Error('도서 API 오류 (' + res.getResponseCode() + ')');
  return JSON.parse(text);
}

function aladinLookup_(isbn, ttbKey) {
  const url = 'https://www.aladin.co.kr/ttb/api/ItemLookUp.aspx'
    + '?ttbkey=' + encodeURIComponent(ttbKey)
    + '&itemIdType=' + (isbn.length === 13 ? 'ISBN13' : 'ISBN')
    + '&ItemId=' + isbn
    + '&output=js&Version=20131101&Cover=Big';
  const data = fetchJson_(url);
  if (data.errorCode) {
    // 8: 존재하지 않는 상품 → '못 찾음'으로 처리, 그 밖의 오류(키 문제 등)는 그대로 알림
    if (String(data.errorCode) === '8') return null;
    throw new Error('알라딘 오류: ' + data.errorMessage);
  }
  const item = data.item && data.item[0];
  if (!item) return null;
  const series = (item.seriesInfo && item.seriesInfo.seriesName) || '';
  const sm = series.match(/^(.*?)\s*(\d+)$/); // 시리즈 이름 끝에 번호가 붙어 오는 경우
  return {
    isbn13: item.isbn13 || (isbn.length === 13 ? isbn : ''),
    title: cleanTitle_(item.title),
    author: cleanAuthors_(item.author),
    publisher: item.publisher || '',
    series: sm ? sm[1] : series,
    series_no: sm ? Number(sm[2]) : '',
    category: pickCategory_(item.categoryName),
    category_path: item.categoryName || '',
    category_source: item.categoryName ? 'api' : '',
    cover_url: item.cover || ''
  };
}

function nlLookup_(isbn, certKey) {
  const url = 'https://www.nl.go.kr/seoji/SearchApi.do?cert_key=' + encodeURIComponent(certKey)
    + '&result_style=json&page_no=1&page_size=1&isbn=' + isbn;
  const data = fetchJson_(url);
  const d = data.docs && data.docs[0];
  if (!d) return null;
  const kdcNames = ['총류', '철학', '종교', '사회과학', '자연과학', '기술과학', '예술', '언어', '문학', '역사'];
  const kdc = String(d.KDC || '').trim();
  return {
    isbn13: d.EA_ISBN || (isbn.length === 13 ? isbn : ''),
    title: cleanTitle_(d.TITLE),
    author: cleanAuthors_(d.AUTHOR),
    publisher: d.PUBLISHER || '',
    series: d.SERIES_TITLE || '',
    series_no: Number(String(d.SERIES_NO || '').replace(/[^0-9]/g, '')) || '',
    category: /^\d/.test(kdc) ? kdcNames[Number(kdc[0])] : '',
    category_path: kdc ? 'KDC ' + kdc : '',
    category_source: /^\d/.test(kdc) ? 'api' : '',
    cover_url: d.TITLE_URL || ''
  };
}

/** '제목 - 부제' 형태에서 부제를 뗍니다. */
function cleanTitle_(t) {
  return String(t || '').split(' - ')[0].trim();
}

/** '이제니 (지은이), 홍길동 (옮긴이)' → '이제니'. 엮은이는 포함, 옮긴이·감수·해설 등은 제외 */
function cleanAuthors_(a) {
  const skip = /(옮긴이|옮김|역자|번역|감수|해설|그림|사진|일러스트)/;
  const names = [];
  String(a || '').split(/[,;]/).forEach(part => {
    part = part.trim();
    if (!part || skip.test(part)) return;
    // 역할 표기는 괄호 안에 오거나(알라딘) 이름 뒤에 띄어 쓴다(국립중앙도서관). 이름 자체는 건드리지 않음
    const name = /\(/.test(part)
      ? part.replace(/\([^)]*\)/g, '').trim()
      : part.replace(/\s+(지은이|지음|저자|글|엮은이|엮음|편저|편|저|외)$/, '').trim();
    if (name && names.indexOf(name) < 0) names.push(name);
  });
  return names.join(' · ');
}

function pickCategory_(path) {
  if (!path) return '';
  const parts = String(path).split('>').map(s => s.trim()).filter(String);
  const depth = Number(PropertiesService.getScriptProperties().getProperty('CATEGORY_DEPTH')) || 3;
  return parts[Math.min(depth, parts.length) - 1] || '';
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
