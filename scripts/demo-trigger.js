'use strict';
// 실행 중인 서버에 데모 시나리오 재생을 요청한다.
const http = require('http');
const port = Number(process.env.OFFICE_PORT) || 4317;
const req = http.request({ host: '127.0.0.1', port, path: '/demo', method: 'POST' }, (res) => {
  console.log(res.statusCode === 204 ? '데모 재생을 시작했습니다. 브라우저를 확인하세요.' : `실패: HTTP ${res.statusCode}`);
  res.resume();
});
req.on('error', () => { console.error(`서버에 연결할 수 없습니다. 먼저 npm start 를 실행하세요 (포트 ${port}).`); process.exit(1); });
req.end();
