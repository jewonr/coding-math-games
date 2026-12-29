// 선생님 계정을 만들거나 비밀번호를 바꾼다. 선생님 컴퓨터에서만 쓴다.
// DATABASE_URL이 가리키는 데이터베이스에 저장하고, 비밀번호는 화면에 보이지 않는다.
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL이 없습니다.'); process.exit(1); }
const { db, closeDb } = await import('../db.js');
const { saveAccount } = await import('../features/admin/server.js');

let hidden = false;
const output = new Writable({ write(chunk, _, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
async function ask(text, secret) {
  if (!secret) return rl.question(text);
  process.stdout.write(text);
  hidden = true; // 입력한 글자가 화면에 나오지 않게 한다
  const answer = await rl.question('');
  hidden = false;
  process.stdout.write('\n');
  return answer;
}

const id = await ask('선생님 아이디: ');
const password = await ask('새 비밀번호(8자 이상): ', true);
const again = await ask('한 번 더: ', true);
const error = password !== again ? '두 비밀번호가 다릅니다' : await saveAccount(db, { id, name: '선생님', folder: '선생님', password, role: 'teacher' });
console.log(error || '저장했습니다.');
rl.close();
await closeDb();
process.exit(error ? 1 : 0);
