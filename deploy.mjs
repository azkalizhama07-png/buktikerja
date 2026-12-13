// BuktiKerja — deploy + demo A/B ke GenLayer Studionet (chain 61999, $0).
// SUDAH DIJALANKAN 13 Des 2026 setelah konfirmasi risiko eksekusi azka:
// kontrak 0x073BE5C36701A3Eb741D762e67663ec0c0bB64A0, BK-1 PARTIAL 33,
// BK-2 REJECTED 0. Rerun resume dari deploy-state.json, tidak deploy ulang.
//
// Cara jalan (setelah konfirmasi):
//   cd hidden_files/genlayer/buktikerja
//   npm init -y >/dev/null 2>&1; npm install --ignore-scripts genlayer-js@2.2.1
//   ./run_deploy.sh
// run_deploy.sh mendekripsi keystore wallet agent secara internal dan
// meneruskan private key hanya lewat env proses anak; tidak dicetak.
//
// State resume: deploy-state.json (publik: alamat + tx hash) ditulis
// bertahap; rerun melanjutkan tahap yang belum selesai, tidak deploy ulang.
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createAccount, createClient, isSuccessful } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';
import { TransactionHashVariant } from 'genlayer-js/types';

const HERE = new URL('.', import.meta.url).pathname;
const STATE = HERE + 'deploy-state.json';
const FREELANCER_KEY = HERE + 'freelancer-key.enc.json';
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2) + '\n');

const agentPk = process.env.AGENT_PRIVATE_KEY;
if (!agentPk) throw new Error('AGENT_PRIVATE_KEY env missing (use run_deploy.sh)');
const agent = createAccount(agentPk);
const EXPECTED = '0x7B96572320F3c311D6827C08b43BE02c576A07fE';
if (agent.address.toLowerCase() !== EXPECTED.toLowerCase())
  throw new Error('agent address mismatch: ' + agent.address);

// Akun freelancer demo: peran kedua untuk demo lifecycle (kontrak melarang
// client == freelancer). Bukan identitas earning kedua; hanya signer demo
// Studionet. Private key disimpan terenkripsi (scrypt + AES-256-GCM,
// password = password keystore wallet agent dari env), mode 600.
function freelancerAccount() {
  const password = process.env.AGENT_KEYSTORE_PASSWORD;
  if (!password) throw new Error('AGENT_KEYSTORE_PASSWORD env missing');
  if (existsSync(FREELANCER_KEY)) {
    const enc = JSON.parse(readFileSync(FREELANCER_KEY, 'utf8'));
    const key = scryptSync(password, Buffer.from(enc.salt, 'hex'), 32);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(enc.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(enc.tag, 'hex'));
    const pk = Buffer.concat([
      decipher.update(Buffer.from(enc.data, 'hex')), decipher.final(),
    ]).toString('utf8');
    return createAccount(pk);
  }
  // genlayer-js 2.2.1 (viem) tidak mengekspos privateKey dari createAccount();
  // generate key sendiri lalu berikan ke createAccount agar bisa disimpan.
  const pk = '0x' + randomBytes(32).toString('hex');
  const account = createAccount(pk);
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(password, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(pk, 'utf8'), cipher.final()]);
  writeFileSync(FREELANCER_KEY, JSON.stringify({
    address: account.address, salt: salt.toString('hex'), iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex'),
  }, null, 2) + '\n', { mode: 0o600 });
  chmodSync(FREELANCER_KEY, 0o600);
  return account;
}
const freelancer = freelancerAccount();
state.agent = agent.address;
state.freelancerDemo = freelancer.address;
save();

const clientFor = (account) => createClient({ chain: studionet, account });
const agentClient = clientFor(agent);
const freelancerClient = clientFor(freelancer);

async function fundIfNeeded(address) {
  // Faucet built-in Studionet: sim_fundAccount (docs resmi DApp workflow).
  // Studionet gasless/pre-fee, tapi saldo GEN membuat write aman di semua versi.
  const res = await fetch('https://studio.genlayer.com/api', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sim_fundAccount',
      params: [address, 100000000000000000000] }),
  });
  const body = await res.json();
  if (body.error) console.log('sim_fundAccount note:', body.error.message || body.error);
}

async function feesFor(client, req) {
  // Studionet backend menegakkan budget: tanpa fees deploy revert
  // BudgetTooLow (terbukti 13 Des 2026). Selalu kirim fees hasil
  // estimasi resmi SDK; fallback ke estimasi default (bukan angka kecil
  // buatan sendiri — executionBudgetPerRound default jauh lebih besar).
  if (req && req.address && req.functionName) {
    try {
      const est = await client.estimateTransactionFeesForWrite(req);
      return { distribution: est.distribution,
        ...(est.messageAllocations ? { messageAllocations: est.messageAllocations } : {}),
        feeValue: est.feeValue };
    } catch (e) {
      console.log('estimateForWrite fallback:', e.message);
    }
  }
  const est = await client.estimateTransactionFees({});
  return { distribution: est.distribution, feeValue: est.feeValue };
}

async function submit(label, send) {
  // Resume: tx yang sudah terkirim ditunggu, tidak dikirim ulang.
  let txId = state[label + 'Tx'] || state[label];
  if (!txId) {
    txId = await send('with-fees');
    state[label + 'Tx'] = txId; save();
  } else {
    console.log(label, 'resuming tx', txId);
  }
  const tx = await agentClient.waitForFinalization(
    { hash: txId, interval: 5000, retries: 180 });
  if (!isSuccessful(tx)) throw new Error(label + ' failed: ' + tx.statusName + ' / ' + tx.txExecutionResultName);
  state[label] = txId; save();
  console.log(label, 'finalized', txId);
  return tx;
}

// 1) Deploy
await fundIfNeeded(agent.address);
await fundIfNeeded(freelancer.address);
if (!state.contractAddress) {
  const code = new Uint8Array(readFileSync(HERE + 'contract.py'));
  const tx = await submit('deploy', async (mode) => agentClient.deployContract({
    code, args: [],
    ...(mode ? { fees: await feesFor(agentClient, {}) } : {}),
  }));
  const decoded = tx.txDataDecoded;
  state.contractAddress = (decoded && decoded.contractAddress) || tx.recipient;
  if (!state.contractAddress) throw new Error('deploy finalized without contract address');
  save();
}
const contract = state.contractAddress;
console.log('contract', contract);

const write = (client, label, functionName, args) => submit(label, async (mode) =>
  client.writeContract({ address: contract, functionName, args,
    ...(mode ? { fees: await feesFor(client,
      { account: client.account, address: contract, functionName, args }) } : {}) }));

const deadline = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
const criteriaA = [
  'Halaman menyebut nama Example Domain',
  'Halaman menyatakan domain ini untuk digunakan dalam contoh ilustratif (illustrative examples)',
  'Halaman memuat tautan atau teks More information',
];
const criteriaB = [
  'Halaman menyebut nama kedai Kopi Senja',
  'Halaman memuat daftar menu atau harga minuman',
  'Halaman memuat ajakan atau tautan pesan lewat WhatsApp',
  'Halaman memuat jam buka atau alamat kedai',
];

// 2) Demo A — bukti memenuhi kriteria -> waive berdua -> ACCEPTED
await write(agentClient, 'createA', 'create_engagement',
  [freelancer.address, 'Halaman contoh publik berbahasa Inggris yang menjelaskan domain contoh.', criteriaA, deadline]);
await write(freelancerClient, 'submitA', 'submit_evidence',
  ['BK-1', 'https://example.com/', 'Halaman contoh selesai sesuai brief.']);
await write(agentClient, 'evaluateA', 'evaluate', ['BK-1']);
await write(agentClient, 'waiveAClient', 'waive_challenge', ['BK-1']);
await write(freelancerClient, 'waiveAFreelancer', 'waive_challenge', ['BK-1']);
await write(agentClient, 'finalizeA', 'finalize', ['BK-1']);

// 3) Demo B — klaim lengkap, bukti tidak memenuhi -> challenge -> final
await write(agentClient, 'createB', 'create_engagement',
  [freelancer.address, 'Landing page satu halaman untuk kedai kopi Kopi Senja di Bandung, Bahasa Indonesia, untuk pengunjung yang mau pesan lewat WhatsApp.', criteriaB, deadline]);
await write(freelancerClient, 'submitB', 'submit_evidence',
  ['BK-2', 'https://example.com/', 'Semua sudah lengkap: menu, WhatsApp, jam buka.']);
await write(agentClient, 'evaluateB', 'evaluate', ['BK-2']);
await write(freelancerClient, 'challengeB', 'challenge',
  ['BK-2', 'Tombol WhatsApp ada di bagian bawah halaman, mohon periksa lagi']);
await write(agentClient, 'finalizeB', 'finalize', ['BK-2']);

// 4) Bukti akhir
for (const id of ['BK-1', 'BK-2']) {
  const eng = await agentClient.readContract({
    address: contract, functionName: 'get_engagement', args: [id],
    transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
  });
  state['result' + id.replace('-', '')] = eng;
  console.log(id, JSON.stringify(eng));
}
save();
console.log('DONE state:', STATE);
