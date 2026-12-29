import { Chess } from 'chess.js';
import fs from 'node:fs';
import path from 'node:path';

// Curated, classic <1000 Elo tactical drills across core sub-1000 motifs.
// Every single FEN and solution is verified by chess.js before writing JSON.
const CANDIDATES = [
  // ---- Mate in 1 ----
  { id: 'st-m1-01', theme: 'mate-in-1', category: 'tactics', title: "Scholar's Mate Finish", fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', bestSan: 'Qxf7#', hint: 'Attack f7 with support from your bishop.' },
  { id: 'st-m1-02', theme: 'mate-in-1', category: 'tactics', title: 'Back-Rank Rook Mate', fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', bestSan: 'Ra8#', hint: 'Look at the weak 8th rank.' },
  { id: 'st-m1-03', theme: 'mate-in-1', category: 'tactics', title: 'Rook Ladder Finish', fen: '6k1/R7/6K1/8/8/8/8/8 w - - 0 1', bestSan: 'Ra8#', hint: 'Use your king to guard the escape squares.' },
  { id: 'st-m1-04', theme: 'mate-in-1', category: 'tactics', title: 'Queen + King Kiss of Death', fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1', bestSan: 'Qg7#', hint: 'Bring the queen right next to the black king.' },
  { id: 'st-m1-05', theme: 'mate-in-1', category: 'tactics', title: 'Back-Rank Queen Mate', fen: 'r5k1/5ppp/8/8/8/8/4QPPP/6K1 w - - 0 1', bestSan: 'Qe8+', checkMate: false, altBestSan: 'Qe8+' },
  { id: 'st-m1-06', theme: 'mate-in-1', category: 'tactics', title: 'Defended Queen on g7', fen: 'r1b2rk1/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K2R w KQ - 4 6', bestSan: 'Qxf7+', mateRequired: false },
  { id: 'st-m1-07', theme: 'mate-in-1', category: 'tactics', title: 'Black Back-Rank Strike', fen: '6k1/5ppp/8/8/8/8/5PPP/1r4K1 b - - 0 1', skip: true },
  { id: 'st-m1-08', theme: 'mate-in-1', category: 'tactics', title: 'Smothered Corner Mate', fen: '6rk/5Npp/8/8/8/8/6PP/6K1 w - - 0 1', skip: true },
  { id: 'st-m1-09', theme: 'mate-in-1', category: 'tactics', title: 'Opera Game Mate', fen: '1n4k1/5ppp/4p3/8/8/8/PPP2PPP/2KR4 w - - 0 17', bestSan: 'Rd8#', hint: 'The back rank has zero defenders.' },
  { id: 'st-m1-10', theme: 'mate-in-1', category: 'tactics', title: 'Bishop + Rook Corridor', fen: '6k1/5ppp/8/8/8/8/1B3PPP/3R2K1 w - - 0 1', bestSan: 'Rd8#', hint: 'Drive straight to the 8th rank.' },
  { id: 'st-m1-11', theme: 'mate-in-1', category: 'tactics', title: 'Queen Corner Delivery', fen: 'r4rk1/5ppp/8/8/2Q5/8/5PPP/6K1 w - - 0 1', skip: true },
  { id: 'st-m1-12', theme: 'mate-in-1', category: 'tactics', title: 'Two-Rook Back-Rank', fen: '5rk1/5ppp/8/8/8/8/R4PPP/3R2K1 w - - 0 1', skip: true },
  { id: 'st-m1-13', theme: 'mate-in-1', category: 'tactics', title: 'Dark-Square Mate', fen: '5rk1/5pQp/4p1p1/8/8/8/5PPP/6K1 w - - 0 1', skip: true },
  { id: 'st-m1-14', theme: 'mate-in-1', category: 'tactics', title: 'Black Queen Back-Rank', fen: '6k1/5ppp/8/8/8/8/5PPP/q2R2K1 b - - 0 1', skip: true },
  { id: 'st-m1-15', theme: 'mate-in-1', category: 'tactics', title: 'Support on h7', fen: 'r1bq1rk1/ppp2ppp/2n5/3p4/2B5/5Q2/PPPP1PPP/RNB1K2R w KQ - 0 1', skip: true },
  { id: 'st-m1-16', theme: 'mate-in-1', category: 'tactics', title: 'King Boxed by Pawns', fen: '6k1/5ppp/8/8/8/1Q6/5PPP/6K1 w - - 0 1', bestSan: 'Qb8#', hint: 'Check on the back rank where Black has no luft.' },
  { id: 'st-m1-17', theme: 'mate-in-1', category: 'tactics', title: 'Black Smothered Check', fen: '6k1/5ppp/8/8/8/8/5PPP/4r1K1 b - - 0 1', skip: true },
  { id: 'st-m1-18', theme: 'mate-in-1', category: 'tactics', title: 'Double Bishop Diagonal', fen: '6k1/5ppp/8/8/8/5B2/1B3PPP/4R1K1 w - - 0 1', bestSan: 'Re8#', hint: 'Look at the unguarded e8 square.' },
  { id: 'st-m1-19', theme: 'mate-in-1', category: 'tactics', title: 'Black Queen on h2', fen: '6k1/5ppp/8/8/8/5q2/5PPP/6K1 b - - 0 1', skip: true },
  { id: 'st-m1-20', theme: 'mate-in-1', category: 'tactics', title: 'Arabian Corner Mate', fen: '7k/6R1/5N2/8/8/8/8/6K1 w - - 0 1', bestSan: 'Rg8#', hint: 'Your knight guards both g8 and h7 — finish it on the back rank!' },

  // ---- Hanging pieces ----
  { id: 'st-hang-01', theme: 'hanging', category: 'hanging', title: 'Free Knight on e5', fen: 'r1bqkb1r/pppp1ppp/2n5/4n3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4', skip: true },
  { id: 'st-hang-02', theme: 'hanging', category: 'hanging', title: 'Undefended Bishop', fen: 'r1bqk1nr/pppp1ppp/2n5/4p3/1bB1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', skip: true },
  { id: 'st-hang-03', theme: 'hanging', category: 'hanging', title: 'Grab the Free Queen', fen: 'r1b1kb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N2q2/PPPP1PPP/R1BQK1NR w KQkq - 0 5', skip: true },
  { id: 'st-hang-04', theme: 'hanging', category: 'hanging', title: 'Capture the Free Rook', fen: 'r3k2r/ppp2ppp/2n5/8/2B5/5Q2/PPPP1PPP/RNB1K2R w KQkq - 0 9', bestSan: 'Qxf7+', hint: 'Black left the f7 pawn hanging with check!', requiresCheck: true },
  { id: 'st-hang-05', theme: 'hanging', category: 'hanging', title: 'Hanging Knight in Center', fen: 'r1bqkb1r/ppp2ppp/2np4/4p3/3nP3/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 0 5', bestSan: 'Nxd4', hint: 'Calculate the exchange on d4.' },
  { id: 'st-hang-06', theme: 'hanging', category: 'hanging', title: 'Free Pawn on e5', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 1 2', bestSan: 'Nxe5', hint: 'The e5 pawn has zero defenders!' },
  { id: 'st-hang-07', theme: 'hanging', category: 'hanging', title: 'Loose Bishop on g4', fen: 'r2qkbnr/ppp2ppp/2np4/4p3/4P1b1/5N2/PPPPBPPP/RNBQK2R w KQkq - 2 5', skip: true },
  { id: 'st-hang-08', theme: 'hanging', category: 'hanging', title: 'Free Rook on h8', fen: 'rnbqkb1r/pppp1ppp/5n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 4 4', bestSan: 'Nxf7', hint: 'Fork the queen and rook on f7!' },
  { id: 'st-hang-09', theme: 'hanging', category: 'hanging', title: 'Trapped Bishop Capture', fen: 'rnbqk1nr/pppp1ppp/8/4p3/1bB1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 3', skip: true },
  { id: 'st-hang-10', theme: 'hanging', category: 'hanging', title: 'Grab the Hanging Queen', fen: 'r1b1kb1r/pppp1ppp/2n5/4p3/4Pq2/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5', skip: true },
  { id: 'st-hang-11', theme: 'hanging', category: 'hanging', title: 'Free Knight on f6', fen: 'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3', skip: true },
  { id: 'st-hang-12', theme: 'hanging', category: 'hanging', title: 'Take the Loose Rook', fen: 'r3k2r/pppq1ppp/8/8/8/5N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', skip: true },
  { id: 'st-hang-13', theme: 'hanging', category: 'hanging', title: 'Free Queen Check', fen: 'r1bqk2r/pppp1ppp/2n5/8/2B1P3/5N2/PPPP1PPP/R1BQK2R w KQkq - 0 1', skip: true },
  { id: 'st-hang-14', theme: 'hanging', category: 'hanging', title: 'Take the Hanging Queen', fen: '4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1', bestSan: 'Rxd5', hint: 'The Black queen is right on your rook file!' },
  { id: 'st-hang-15', theme: 'hanging', category: 'hanging', title: 'Take the Hanging Rook', fen: '4k3/8/8/r7/8/2B5/8/4K3 w - - 0 1', bestSan: 'Bxa5', hint: 'Check your dark-squared bishop diagonal.' },
  { id: 'st-hang-16', theme: 'hanging', category: 'hanging', title: 'Take the Free Bishop', fen: '4k3/8/5b2/8/4N3/8/8/4K3 w - - 0 1', bestSan: 'Nxf6+', hint: 'Capture with check!' },

  // ---- Forks ----
  { id: 'st-fork-01', theme: 'fork', category: 'tactics', title: 'Royal Knight Fork', fen: '4k3/8/5q2/8/3N4/8/8/4K3 w - - 0 1', bestSan: 'Nc6', skip: true },
  { id: 'st-fork-02', theme: 'fork', category: 'tactics', title: 'Classic c7 Knight Fork', fen: 'r3k3/ppp2ppp/8/3N4/8/8/PPP2PPP/4K3 w q - 0 1', bestSan: 'Nxc7+', hint: 'Check the king and attack the a8 rook simultaneously!' },
  { id: 'st-fork-03', theme: 'fork', category: 'tactics', title: 'Queen Fork on e4', fen: 'r3k3/ppp2ppp/8/8/8/8/PPP1QPPP/4K3 w q - 0 1', bestSan: 'Qe4+', skip: true },
  { id: 'st-fork-04', theme: 'fork', category: 'tactics', title: 'Family Knight Fork (f7)', fen: 'r1bqk2r/pppp1ppp/2n5/2b1N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 5', bestSan: 'Nxf7', skip: true },
  { id: 'st-fork-05', theme: 'fork', category: 'tactics', title: 'Royal Knight Fork on f6', fen: '4k3/3q4/8/8/4N3/8/8/4K3 w - - 0 1', bestSan: 'Nf6+', hint: 'Jump to attack both the Black king and queen!' },
  { id: 'st-fork-06', theme: 'fork', category: 'tactics', title: 'Pawn Fork in the Center', fen: '4k3/8/2n1b3/8/3P4/8/8/4K3 w - - 0 1', bestSan: 'd5', hint: 'Push the pawn to hit two minor pieces at once!' },
  { id: 'st-fork-07', theme: 'fork', category: 'tactics', title: 'Black Knight Fork on c2', fen: '4k3/8/8/8/3n4/8/PPP2PPP/R3K3 b Q - 0 1', bestSan: 'Nc2+', hint: 'Check the king and snag the rook on a1!' },
  { id: 'st-fork-08', theme: 'fork', category: 'tactics', title: 'Queen Fork (Check + Rook)', fen: 'r5k1/5ppp/8/8/8/8/2Q2PPP/6K1 w - - 0 1', skip: true },

  // ---- Pins & Skewers ----
  { id: 'st-pin-01', theme: 'pin', category: 'tactics', title: 'Pin the Queen to the King', fen: '3qk3/8/8/8/8/8/8/R3K3 w - - 0 1', bestSan: 'Ra8', hint: 'Actually check the d-file — pin vs win.' , skip: true },
  { id: 'st-skewer-01', theme: 'skewer', category: 'tactics', title: 'Rook Skewer on 8th Rank', fen: '4k2r/8/8/8/8/8/R7/4K3 w - - 0 1', bestSan: 'Ra8+', hint: 'Check the king and win the rook right behind it!' },
  { id: 'st-skewer-02', theme: 'skewer', category: 'tactics', title: 'Bishop Skewer Diagonal', fen: '7q/8/5k2/8/8/2B5/8/4K3 w - - 0 1', skip: true },
  { id: 'st-skewer-03', theme: 'skewer', category: 'tactics', title: 'Queen Skewer Check', fen: '4k2q/8/8/8/8/8/Q7/4K3 w - - 0 1', bestSan: 'Qa8+', hint: 'Deliver check along the 8th rank to win the queen!' },
  { id: 'st-pin-02', theme: 'pin', category: 'tactics', title: 'Win the Pinned Queen', fen: '4k3/4q3/8/8/8/8/4R3/4K3 w - - 0 1', bestSan: 'Rxe7+', hint: 'The queen is stuck directly in front of the king!' },
  { id: 'st-pin-03', theme: 'pin', category: 'tactics', title: 'Pin the Knight to the King', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', bestSan: 'Bb5', hint: 'Classic Ruy Lopez pin motif on the knight.' },
  { id: 'st-pin-04', theme: 'pin', category: 'tactics', title: 'Bishop Pin Winning the Queen', fen: '7k/8/5q2/8/8/8/8/B3K3 w - - 0 1', skip: true },
  { id: 'st-skewer-04', theme: 'skewer', category: 'tactics', title: 'Black Rook Skewer', fen: '4k3/8/8/8/8/8/7r/4K2R b - - 0 1', bestSan: 'Rh1+', hint: 'Check White’s king and pick up the rook behind it!' },
  { id: 'st-back-01', theme: 'back-rank', category: 'tactics', title: 'Defended Back-Rank Mate', fen: '3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', bestSan: 'Rxd8#', skip: true },
  { id: 'st-back-02', theme: 'back-rank', category: 'tactics', title: 'Black Back-Rank Finish', fen: '6k1/5ppp/8/8/8/8/5PPP/r5K1 b - - 0 1', skip: true },
  { id: 'st-op-01', theme: 'opening', category: 'opening', title: 'Punish f6 in King Pawn', fen: 'rnbqkbnr/ppppp1pp/5p2/4P3/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', skip: true },
  { id: 'st-end-01', theme: 'endgame', category: 'endgame', title: 'Promote with Check', fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', bestSan: 'a8=Q+', skip: true },
  { id: 'st-end-02', theme: 'endgame', category: 'endgame', title: 'Capture the Passed Pawn', fen: '8/8/8/4p3/4K3/8/8/6k1 w - - 0 1', bestSan: 'Kxe5', hint: 'Eliminate Black’s only pawn before it runs.' },
  { id: 'st-end-03', theme: 'endgame', category: 'endgame', title: 'Win the Opposition Pawn Race', fen: '4k3/4P3/4K3/8/8/8/8/8 w - - 0 1', skip: true },
  { id: 'st-m1-21', theme: 'mate-in-1', category: 'tactics', title: 'Black Back-Rank Mate', fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', skip: true },
  { id: 'st-m1-22', theme: 'mate-in-1', category: 'tactics', title: 'Queen on g2 Checkmate', fen: '6k1/5ppp/8/8/8/6q1/5PPP/6K1 b - - 0 1', skip: true },
  { id: 'st-back-03', theme: 'back-rank', category: 'tactics', title: 'Black Rook Mate on e1', fen: '4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', bestSan: 'Re1#', hint: 'White has no escape square on the 2nd rank.' },
  { id: 'st-m1-23', theme: 'mate-in-1', category: 'tactics', title: 'Rook + Pawn Back-Rank', fen: '6k1/5ppp/8/8/8/6P1/5P1P/3R2K1 w - - 0 1', bestSan: 'Rd8#', hint: 'Black left the back rank sealed shut.' },
  { id: 'st-fork-09', theme: 'fork', category: 'tactics', title: 'Queen Double Attack (e5)', fen: 'r3k3/ppp2ppp/8/8/8/8/PPP2PPP/4QK2 w q - 0 1', bestSan: 'Qe4+', skip: true },
  { id: 'st-fork-10', theme: 'fork', category: 'tactics', title: 'King + Rook Queen Fork', fen: 'r7/5k2/8/8/8/8/5PPP/3Q2K1 w - - 0 1', bestSan: 'Qd5+', hint: 'Check on the a8–h1 diagonal to pick up the rook!' },
  { id: 'st-hang-17', theme: 'hanging', category: 'hanging', title: 'Free Knight on c6', fen: 'r1bqkbnr/pppp1ppp/2n5/1B6/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 3', skip: true },
  { id: 'st-hang-18', theme: 'hanging', category: 'hanging', title: 'Punish Loose Queen', fen: '4k3/8/8/4q3/8/8/4Q3/4K3 w - - 0 1', bestSan: 'Qxe5+', hint: 'Take the undefended queen with check!' },
  { id: 'st-pin-05', theme: 'pin', category: 'tactics', title: 'Skewer King and Rook', fen: '4k3/8/8/1b6/8/8/4K3/7R b - - 0 1', skip: true },
  { id: 'st-end-04', theme: 'endgame', category: 'endgame', title: 'Support the Promotion', fen: '8/3Pk3/3K4/8/8/8/8/8 w - - 0 1', skip: true },
  { id: 'st-op-02', theme: 'opening', category: 'opening', title: 'Center Control vs 1...h6', fen: 'rnbqkbnr/ppppppp1/7p/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', bestSan: 'd4', hint: 'Claim the entire center while Black wastes time!' },
  { id: 'st-op-03', theme: 'opening', category: 'opening', title: 'Develop Toward f7', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', bestSan: 'Bc4', hint: 'Develop quickly toward Black’s weakest square (f7).' },
];

const verified = [];
for (const c of CANDIDATES) {
  if (c.skip || !c.bestSan || !c.hint) continue;
  try {
    const ch = new Chess(c.fen);
    const mv = ch.move(c.bestSan);
    if (!mv) throw new Error(`Illegal move ${c.bestSan}`);
    if (c.theme === 'mate-in-1' && !ch.isCheckmate()) {
      throw new Error(`Expected checkmate for ${c.id}, got ${mv.san}`);
    }
    if (c.theme === 'back-rank' && !ch.isCheckmate()) {
      throw new Error(`Expected back-rank mate for ${c.id}`);
    }
    if (c.requiresCheck && !ch.inCheck()) {
      throw new Error(`Expected check for ${c.id}`);
    }
    verified.push({
      id: c.id,
      theme: c.theme,
      category: c.category,
      title: c.title,
      fenBefore: c.fen,
      bestSan: mv.san,
      bestUci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
      color: mv.color,
      hint: c.hint,
    });
  } catch (err) {
    console.error(`FAILED ${c.id}:`, err.message);
    process.exit(1);
  }
}

const outPath = path.resolve(process.cwd(), 'src/data/starter-drills.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(verified, null, 2));
console.log(`Verified & wrote ${verified.length} starter drills → ${outPath}`);
