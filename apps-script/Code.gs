/**
 * 우리 집 서재 앱 - Apps Script 백엔드 (1~3단계: list / add / update / delete)
 *
 * 이 코드는 구글 시트의 [확장 프로그램 > Apps Script]에 붙여 넣어 사용합니다.
 * 접속 키와 API 키는 코드에 쓰지 말고 [프로젝트 설정 > 스크립트 속성]에 저장하세요.
 *   - ACCESS_KEY : 두 사람이 앱 설정에 입력할 공용 접속 키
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

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
