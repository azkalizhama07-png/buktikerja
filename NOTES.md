# NOTES — API terverifikasi vs yang masih perlu dicek saat deploy

Tanggal riset: 13 Des 2026. Sumber utama docs resmi (versi `.md` dibaca
karena versi HTML membuang blok kode). Tidak ada sign-in, deploy,
transaksi, install paket, atau submit pada tahap ini.

## Terverifikasi dari docs resmi

| API / aturan | Sumber |
|---|---|
| Header baris pertama `# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }` + `from genlayer import *` + `class X(gl.Contract)` | first-intelligent-contract.md |
| Blok nondet = fungsi Python tanpa argumen, wajib dipanggil lewat `gl.eq_principle.*` / `gl.vm.run_nondet_unsafe`; storage tidak bisa diakses dari dalam blok nondet; state interpreter tidak diteruskan keluar | first-intelligent-contract.md |
| `gl.nondet.web.render(url, mode='html')`; mode `"text"` untuk halaman yang butuh JS / teks terbaca | first-intelligent-contract.md; examples/snippets |
| `gl.nondet.web.get(url)` → `.body` bytes | examples/snippets |
| `gl.nondet.exec_prompt(prompt, response_format="json")` → dict ter-parse; label/output tetap harus divalidasi, leader melempar `gl.vm.UserError` bila di luar himpunan yang diizinkan | examples/snippets |
| `gl.vm.run_nondet_unsafe(leader_fn, validator_fn)`; validator menerima `leader_result`, cek `isinstance(leader_result, gl.vm.Return)`, nilai leader di `.calldata`; validator menilai ulang sendiri lalu membandingkan field keputusan (partial field matching); alasan teks tidak dibandingkan | equivalence-principle.md (Pattern 1) |
| Validator yang hanya memeriksa bentuk JSON leader = bukan konsensus; wajib verifikasi independen dari sumber yang sama | equivalence-principle.md |
| `strict_eq` hanya untuk hasil objektif identik; jangan untuk output LLM | first-intelligent-contract; llm-hello-world |
| `gl.eq_principle.prompt_non_comparative(fn, task, criteria)` untuk output open-ended (tidak dipakai di sini: keputusan kita terstruktur, comparative/custom validator lebih tepat menurut docs) | llm-hello-world; equivalence-principle.md |
| Storage: field kelas beranotasi tipe; `list[T]`→`DynArray[T]`, `dict[K,V]`→`TreeMap[K,V]`, `int` tidak didukung untuk field persisten (pakai `u256`/`bigint`); custom type wajib `@allow_storage` (+`@dataclass` pada contoh) | storage; types/collections |
| `@gl.public.view` / `@gl.public.write` / `@gl.public.write.payable` | full-documentation / snippets |
| `gl.message.sender_address` (Address), `origin_address`, `contract_address`, `value`, `chain_id` | features/transaction-context.md |
| Waktu deterministik: `datetime.now(timezone.utc)` / `time.time()` dipatok ke timestamp transaksi, sama di semua validator; `gl.message_raw['datetime']` ISO 8601 | features/transaction-context.md |
| Argumen/return calldata: `int`, `str`, `bool`, `bytes`, `Address`, list, dict | examples/snippets |
| `Address(str)` konstruktor; `TreeMap` mendukung `in`, `.get(k, default)`, item assignment; `DynArray.append/pop/len/index` | types/collections; types/address |
| Mutasi field dataclass di dalam TreeMap (`self.matches[id].winner = ...`) muncul di contoh resmi Pattern 1 | equivalence-principle.md |
| Ide "Bounty Review and Payout" & "Performance-based Contracting" ada di daftar ide resmi — BuktiKerja adalah varian adjudikasi milestone-nya dengan lifecycle challenge | ideas |

## Belum terverifikasi — wajib dicek saat deploy di Studio

1. **Hash runner `Depends`** di atas diambil dari docs first-contract
   (last_updated 2026-11-19). Pastikan Studio Studionet menerima hash
   persis itu; bila Studio menyisipkan header versinya sendiri saat
   membuat kontrak baru, pakai header Studio dan catat bedanya.
2. **`criteria: list` sebagai parameter write** — docs menyebut list
   bisa di-encode calldata, tapi UI Studio mungkin mengharapkan format
   input tertentu (JSON array). Bila UI menolak, fallback: ubah
   parameter menjadi `criteria_json: str` dan `json.loads` di dalam
   (validasi yang sama). Jangan mengubah desain lain.
3. **Return `list` dari leader_fn** (`run_nondet_unsafe` mengembalikan
   list of dict) — contoh resmi mengembalikan dict/str/angka. Bila
   calldata menolak list-of-dict bersarang, fallback: leader
   mengembalikan `json.dumps(verdicts)` (str) dan pemanggil
   `json.loads`. Validator sudah menormalisasi dari calldata apa pun
   bentuk list-nya; sesuaikan bila jadi str.
4. **`str(Address)`** untuk view `get_engagement` — format persisnya
   (hex checksummed/lowercase) belum terverifikasi dari docs resmi;
   hanya dipakai untuk tampilan, bukan perbandingan (perbandingan
   memakai objek `Address` langsung).
5. **Reassignment dataclass utuh ke TreeMap** (`self.engagements[id] =
   eng` setelah mutasi lokal) — pola mutasi field langsung ada di
   contoh resmi; reassignment objek yang sama diasumsikan setara, cek
   saat demo (state harus berubah setelah submit_evidence).
6. **`u256` aritmetika** — kontrak menghindari aritmetika u256 langsung
   (semua lewat `int(...)` lalu bungkus `u256(...)`); parameter
   `deadline: u256` dari UI Studio: pastikan input angka besar diterima.
7. **`gl.nondet.web.render` pada URL demo** — halaman yang memblokir
   bot / butuh login akan menghasilkan teks kosong/login wall; penilai
   akan menandai fail (perilaku aman, tapi demo harus memakai halaman
   publik yang benar-benar terbaca). Batas ukuran/timeout render tidak
   didokumentasikan di halaman yang dibaca.
8. **`exec_prompt` response_format="json"** bisa saja mengembalikan str
   pada sebagian build — `_normalize_verdicts` sudah menangani keduanya.
9. **Biaya/gas Studionet & faucet** — konteks tugas menyebut faucet
   built-in; jumlah dan kecukupannya untuk beberapa evaluasi LLM
   (leader + validator masing-masing render+prompt) belum diuji.
10. **Lint `genvm-lint`** disebut di docs tooling (cek import terlarang,
    nondet di luar blok, storage type) — belum dijalankan karena tahap
    ini tanpa install paket. Jalankan sebelum deploy bila tersedia di
    Studio/CLI. Kontrak hanya mengimpor `genlayer`, `dataclasses`,
    `datetime`, `json`.
11. **Portal submit** — syarat persis (link GitHub azka mungkin wajib,
    format bukti deploy) belum dibaca dari Portal; bukan tahap ini.

## Keputusan desain yang disengaja

- **Tanpa dana**: tidak ada `payable`/transfer. Menghindari risiko
  escrow dan memfokuskan novelty pada adjudikasi + lifecycle.
- **Skor deterministik**, bukan skor LLM: menghindari toleransi numerik
  dan membuat putusan bisa diaudit ulang dari vektor verdict.
- **Toleransi validator 1 kriteria (n≥3) + bucket identik**: kompromi
  antara konsensus yang bisa tercapai dan perlindungan keputusan akhir.
  Bila demo menunjukkan `undetermined` berulang, perketat kriteria demo
  dulu sebelum melonggarkan toleransi.
- **Kriteria/brief disimpan apa adanya** (bukan hash): reviewer dan
  kedua pihak bisa membaca syarat yang dikunci langsung dari state.
- **`challenge` hanya sekali & proposal hasil challenge final**:
  mencegah loop challenge tanpa akhir; jalur perbaikan freelancer
  adalah attempt bukti baru sebelum challenge dipakai.
