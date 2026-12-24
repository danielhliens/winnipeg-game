/* ===================================================================
   DOWNTOWN rules: the one rules file shared by the game and the balance simulator (sim/v2).
   Economy (chips × mult, Dec 23): S1 Labs set the Base, S2 Stashes multiply it by their cut, S3 Corners and Fronts by Street Value.
   Every line pays Base × Cut × Street Value in full; every operation also earns its own hand. Adding an operation never lowers Cash.
   Every tunable number lives in T; every card's mechanics and text live in C.
   Plain JS, no DOM: the game includes it in game.js, node loads it with require().
   =================================================================== */
(function (root) {
'use strict';

/* ---------- tunables ---------- */
const T = {
  unit: 5,                                  // only for the count's Base × Cut × Street Value display (night(): sold × unit)
  chips: {stash: 30, corner: 20, front: 20, crew: 60},   // each operation's own hand: chips × its mult (cut, Street Value, level); a Lab's hand is its Base
  labBase: 10,                              // a Lab's Base is its gang's base × card size × level; extra Base from cards adds on top
  maxOps: 4,                                // operations per neighbourhood
  plays: 2, draw: 3, hand0: 6, handMax: 8, extraPlay: [1, 2, 3],
  openLine: 0, openOps: 2,                  // week 1's hand: any 2 operations, a Push or Hit, the rest moves and upgrades (openLine: the old full line)
  estCurve: 'sqrt',                        // the Cartel's established-links bonus: est × 2√n for n established links
  moveAtk: 3, hitAtk: 4, loot: .25,        // no dice in fights: your Push brings ⚔3 and can reach any rival neighbourhood, a Hit ⚔4; a won Push loots 25% of the week's quota (+2 stacks), a landed Hit half that
  war: {every: 4, defW: 1.5, k: 1, loot: .5, stacks: 3, take: 2, first: .7},   // boss weeks: all-out war, your total (⚔ + 1.5×🛡 of every operation) against the rival's whole turf, before the count
  quotas: [60, 400, 5000, 16000, 26000, 33000, 39000, 46000, 51000, 56000, 63000, 69000, 74000, 80000, 87000, 95000],   // chips economy (Dec 23): steep to week 5, then about +8% a week   // the same in every district   // 16 weeks; 4, 8, 12, 16 are war weeks (no quota bump)
  siteStreet: {quiet: 0, main: .5, busy: 1, prime: 1.5},   // foot traffic raises a seller's Street Value
  turfStreet: .5,                           // Corners and Fronts in a held neighbourhood
  heatGainDiv: 1.5,                         // a neighbourhood gains (its operations' heat) / 1.5 a week
  linkBuff: .08,                            // a link adds 8% for every week it has survived
  cool: 1, homeCool: 2,                     // heat cools 1 a week (2 on home turf)
  lvlCapBase: 3, pastCut: .25, pastStreet: .5,   // past level 3: Stash +0.25 cut, Corner +0.5 Street a level (a Lab's Base keeps growing with its level)
  skim: .10, skimBorder: .20,
  warrantAt: 3, raidAt: 5, warrantP: .15, raidP: .5, heatMax: 5,
  lvlHeat: .34,                             // each level past 3 adds a third of a heat
  rival: {start: 3, expandP: .22, hitP: .6, pushP: .4, atk0: 3, atkWk: .35, loseAt: .6, ramp: .015},
  district: {street: 0, cool: 0, hot: null, hotStreet: 0},   // the chosen district's one rule (DISTRICTS), set when the run starts
  busyAt: 15,                               // a site is on a busy street with 15+ shops within 200 m: one measure for the whole city, so the suburbs really are quieter
  stacks: {meet: 4, overStep: .25, overMax: 12, perHeld: 5, heldMax: 5, start: 4},
};

/* ---------- districts: each run is played in one, like a Balatro deck. One rule each, shown only when you pick it ---------- */
const DISTRICTS = {
  downtown: {name: 'Downtown', title: 2, tag: 'Busy streets', rule: 'Street Value +1', street: 1},   // title: its number on the title screen's city map
  stvital: {name: 'St. Vital', title: 11, tag: 'The Mall', rule: 'Sellers in St. Vital Centre: +2 Street Value. Nobody starts there.', hot: 'St. Vital Centre', hotStreet: 2},
};
const setDistricts = list => { for (const k in DISTRICTS) delete DISTRICTS[k]; for (const d of list) DISTRICTS[d.key] = d; };   // another city's districts and their rules
const setDistrict = k => { const d = DISTRICTS[k] || {}, hot = d.hot ? NBS.find(i => NB[i].name === d.hot) ?? null : null;   // the hotspot by name, from the loaded map
  T.district = {street: d.street || 0, cool: d.cool || 0, hot, hotStreet: hot != null ? d.hotStreet || 0 : 0}; return d; };

/* ---------- operations, per level 1..3 (levels past 3 extend the table) ---------- */
const OPS = {
  lab:    {size: 1, heat: 2, atk: 0, def: 2, site: 'industrial'},   // Base = gang base × size × level; lines (out) come from the gang
  stash:  {cut: [2, 2.5, 3], heat: 1, atk: 0, def: 4, inn: [2, 3, 4], out: [2, 3, 4], site: 'house'},
  corner: {street: [3, 4, 5], heat: 1, atk: 1, def: 3, inn: [1, 2, 3], site: 'corner'},
  front:  {street: [2.5, 3.5, 4.5], heat: 1, atk: 0, def: 3, inn: [1, 2, 3], site: 'store'},
  crew:   {atk: [4, 6, 8], def: [3, 5, 7], cover: [2, 3, 4], heat: 0, site: 'any'},
};
const OP_NAME = {lab: 'Lab', stash: 'Stash', corner: 'Corner', front: 'Front', crew: 'Crew'};

/* ---------- cards: mechanics and the text players read ---------- */
// kind: op | move | upg | enh | conn. gang: only in that gang's deck and shop.
const C = {
  /* ===== THE CARTEL: wide. Many links, logistics, links that pay the longer they run ===== */
  'Cook Site': {gang: 'cartel', kind: 'op', op: 'lab', cost: 4, art: 'Lab', text: 'Industrial.'},
  'Warehouse Lab': { face: 'Big Base, hot.',gang: 'cartel', kind: 'op', op: 'lab', cost: 7, mod: {size: 1.8, heat: 3, def: 1}, text: 'Industrial. 80% more Base.'},
  'Drop House': {gang: 'cartel', kind: 'op', op: 'stash', cost: 4, art: 'Stash House', text: 'House.'},
  'Mule Run': { face: 'Feeds 4 sellers.',gang: 'cartel', kind: 'op', op: 'stash', cost: 6, mod: {cut: [1.6, 2, 2.4], out: [4, 5, 6]}, text: 'House. Feeds 4 sellers.'},
  'Plaza': {gang: 'cartel', kind: 'op', op: 'corner', cost: 4, art: 'Corner', text: 'Corner. Busy streets pay more.'},
  'Street Team': { face: 'No heat.',gang: 'cartel', kind: 'op', op: 'corner', cost: 5, mod: {street: [2.5, 3.5, 4.5], heat: 0}, text: 'Corner. No heat.'},
  'Lookouts': {gang: 'cartel', kind: 'op', op: 'crew', cost: 5, art: 'Crew', text: 'House or corner. Guards every line in reach: no skim.'},
  'Enforcer': { face: 'Built to attack.',gang: 'cartel', kind: 'op', op: 'crew', cost: 6, mod: {atk: [6, 8, 10], def: [2, 3, 4]}, text: 'House or corner. Guards every line in reach: no skim.'},
  'Express': { face: 'Links reach 1 hood further.',gang: 'cartel', kind: 'enh', cost: 5, fx: 'Express', glyph: 'car', kw: [['car', '+1', 'neighbourhood further to link']], text: 'Links one neighbourhood further.'},
  'Bulk': { face: 'This Lab: +$25 Base.',gang: 'cartel', kind: 'enh', cost: 5, on: 'lab', ex: {base: 25}, glyph: 'box', kw: [['cash', '+$25', 'Base here']], text: 'Lab: +$25 Base.'},
  'Burner Phones': { face: 'This spot makes 1 less heat.',gang: 'cartel', kind: 'enh', cost: 4, ex: {heat: -1}, glyph: 'eye', kw: [['flame', '−1', 'heat here']], text: '−1 heat here.'},
  'Armed': { face: '+2 ⚔ here, and +1 heat.',gang: 'cartel', kind: 'enh', cost: 4, ex: {atk: 2, heat: 1}, glyph: 'fist', kw: [['sword', '+2', '⚔ here'], ['flame', '+1', 'heat here']], text: '+2 ⚔ here, +1 heat.'},
  'Takeover': { face: 'Push a rival hood. Win: take it and loot.',gang: 'cartel', kind: 'move', cost: 4, tgt: 'rivalnb', fx: 'Push', text: 'Push a rival neighbourhood: ⚔3 plus your operations next door. Win: take it and loot. At home: +4 🛡 this week.'},
  'Ambush': { face: 'Hit a rival spot nearby. Win: loot.',gang: 'cartel', kind: 'move', cost: 4, tgt: 'rop', fx: 'Hit', text: 'Hit a rival spot next to your turf: ⚔4 plus half your ⚔ next door. Win: it’s gone, and you loot.'},
  'Street Price War': { face: 'Border Corners: +1 Street Value this week.',gang: 'cartel', kind: 'move', cost: 4, tgt: 'none', text: 'Corners on the rival border: +1 Street Value this week.'},
  'Lie Low': { face: '1 less heat everywhere. One hood idles.',gang: 'cartel', kind: 'move', cost: 3, tgt: 'nb', text: '−1 heat everywhere. The chosen neighbourhood sells nothing this week.'},
  'Expand': { face: '+1 level, up to 3.',gang: 'cartel', kind: 'upg', cost: 5, fx: 'Upgrade', text: '+1 level to an operation, up to 3.'},
  'Chemist': { face: 'Every Lab: +$20 Base.',gang: 'cartel', kind: 'conn', cost: 7, cx: [{k: 'base', op: 'lab', v: 20}], glyph: 'flask', kw: [['cash', '+$20', 'Base at every Lab']], text: 'Every Lab: +$20 Base.'},
  'Wholesaler': { face: 'Every Stash cuts 0.5 more.',gang: 'cartel', kind: 'conn', cost: 8, cx: [{k: 'cut', op: 'stash', v: .5}], glyph: 'box', kw: [['mult', '+½', 'cut at every Stash']], text: 'Every Stash: +0.5 cut.'},
  'Fence': { face: 'Unlinked operations: own $ ×2.',gang: 'cartel', kind: 'conn', cost: 6, glyph: 'stack', kw: [['cash', '×2', 'own $ on operations with no links']], text: 'Operations with no links earn double their own $.'},
  'Courier Network': { face: 'Lab → seller links: +1 Street Value.',gang: 'cartel', kind: 'conn', cost: 7, glyph: 'van', kw: [['van', '+1', 'Street Value on Lab → seller links']], text: 'Lab → seller links: +1 Street Value.'},
  'Plaza Boss': { face: 'Corners in a full line: +1 Street Value.',gang: 'cartel', kind: 'conn', cost: 8, cx: [{k: 'street', op: 'corner', v: 1, when: 'line'}], glyph: 'flag', kw: [['cash', '+1', 'Street Value on Corners in a full line']], text: 'Corners in a neighbourhood with a full line: +1 Street Value.'},
  'Import Line': { face: 'Labs +$6 Base each week held, max +$50.',gang: 'cartel', kind: 'conn', cost: 7, cx: [{k: 'base', op: 'lab', grow: 6, max: 50}], glyph: 'van', kw: [['cash', '+$6', 'Base at every Lab, each week you keep it (up to +$50)']], text: 'Every Lab: +$6 Base for each week you’ve had this, up to +$50.'},

  /* ===== THE FAMILY: tall. Few operations, levelled high, clean money ===== */
  'Back Kitchen': {gang: 'family', kind: 'op', op: 'lab', cost: 4, art: 'Lab', text: 'Industrial.'},
  'Back Room': { face: 'No Warrants.',gang: 'family', kind: 'op', op: 'lab', cost: 6, mod: {size: .8, heat: 1, noWarrant: 1}, text: 'Industrial. Warrants can’t touch it.'},
  'Cousin’s Place': {gang: 'family', kind: 'op', op: 'stash', cost: 4, art: 'Stash House', text: 'House.'},
  'Social Club': { face: '1 in, 1 out.',gang: 'family', kind: 'op', op: 'stash', cost: 7, mod: {cut: [3, 3.5, 4], inn: [1, 1, 2], out: [1, 1, 2]}, text: 'House. Big cut, 1 link in and 1 out.'},
  'Storefront': { face: 'Store or bar.',gang: 'family', kind: 'op', op: 'front', cost: 5, art: 'Front Business', text: 'Store or bar.'},
  'Street Corner': {gang: 'family', kind: 'op', op: 'corner', cost: 4, art: 'Corner', text: 'Corner. Busy streets pay more.'},
  'Associates': {gang: 'family', kind: 'op', op: 'crew', cost: 5, art: 'Crew', text: 'House or corner. Guards every line in reach: no skim.'},
  'Soldier': { face: 'Built to defend.',gang: 'family', kind: 'op', op: 'crew', cost: 6, mod: {atk: [2, 3, 4], def: [6, 8, 10]}, text: 'House or corner. Guards every line in reach: no skim.'},
  'Low Profile': { face: 'This spot makes 1 less heat.',gang: 'family', kind: 'enh', cost: 4, ex: {heat: -1}, glyph: 'eye', kw: [['flame', '−1', 'heat here']], text: '−1 heat here.'},
  'Reinforced': { face: '+3 🛡 here.',gang: 'family', kind: 'enh', cost: 4, ex: {def: 3}, glyph: 'shield', kw: [['shield', '+3', '🛡 here']], text: '+3 🛡 here.'},
  'Prime Spot': { face: 'This seller: +1 Street Value.',gang: 'family', kind: 'enh', cost: 5, on: 'corner', ex: {street: 1}, glyph: 'target', kw: [['cash', '+1', 'Street Value here']], text: 'Seller: +1 Street Value.'},
  'Pure': { face: 'This Stash cuts 0.5 more.',gang: 'family', kind: 'enh', cost: 5, on: 'stash', ex: {cut: .5}, glyph: 'flask', kw: [['mult', '+½', 'cut here']], text: 'Stash: +0.5 cut.'},
  'Muscle In': { face: 'Push a rival hood. Win: take it and loot.',gang: 'family', kind: 'move', cost: 4, tgt: 'rivalnb', fx: 'Push', text: 'Push a rival neighbourhood: ⚔3 plus your operations next door. Win: take it and loot. At home: +4 🛡 this week.'},
  'Make an Example': { face: 'Hit a rival spot nearby. Win: loot.',gang: 'family', kind: 'move', cost: 4, tgt: 'rop', fx: 'Hit', text: 'Hit a rival spot next to your turf: ⚔4 plus half your ⚔ next door. Win: it’s gone, and you loot.'},
  'Bribe': { face: '2 less heat in one of your hoods.',gang: 'family', kind: 'move', cost: 3, tgt: 'nb', text: '−2 heat in one of your neighbourhoods.'},
  'Protection Racket': { face: 'Empty hoods next to your Fronts pay $15.',gang: 'family', kind: 'move', cost: 4, tgt: 'none', text: 'Each empty neighbourhood next to your Fronts pays $15 this week.'},
  'Promotion': { face: '+1 level, up to 3.',gang: 'family', kind: 'upg', cost: 5, fx: 'Upgrade', text: '+1 level to an operation, up to 3.'},
  'Overhaul': { face: '+1 level past 3, up to 10.',gang: 'family', kind: 'upg', cost: 8, past: 1, text: '+1 level to an operation past 3, up to 10.'},
  'Consigliere': { face: '+1 Connection slot.',gang: 'family', kind: 'conn', cost: 6, glyph: 'house', kw: [['plus', '+1', 'Connection slot']], text: '+1 Connection slot.'},
  'Laundromat': { face: 'Every Front: +1 Street Value.',gang: 'family', kind: 'conn', cost: 7, cx: [{k: 'street', op: 'front', v: 1}], glyph: 'shop', kw: [['cash', '+1', 'Street Value at every Front']], text: 'Every Front: +1 Street Value.'},
  'Omerta': { face: 'Every second rival Hit on you fails.',gang: 'family', kind: 'conn', cost: 7, title: 'Omertà', glyph: 'eye', kw: [['shield', '½', 'of rival Hits fail']], text: 'Every second rival Hit on you fails.'},
  'Promoter': { face: 'Every seller: +0.5 Street Value.',gang: 'family', kind: 'conn', cost: 8, cx: [{k: 'street', op: 'seller', v: .5}], glyph: 'note', kw: [['cash', '+½', 'Street Value at every seller']], text: 'Every Corner and Front: +0.5 Street Value.'},
  'Old Friends': { face: 'Stashes +0.1 cut each week held, max +1.',gang: 'family', kind: 'conn', cost: 7, cx: [{k: 'cut', op: 'stash', grow: .1, max: 1}], glyph: 'house', kw: [['mult', '+0.1', 'cut at every Stash, each week you keep it (up to +1)']], text: 'Every Stash: +0.1 cut for each week you’ve had this, up to +1.'},
  'Made Men': { face: 'Crew +1 🛡 each week held, max +6.',gang: 'family', kind: 'conn', cost: 6, cx: [{k: 'def', op: 'crew', grow: 1, max: 6}], glyph: 'shield', kw: [['shield', '+1', '🛡 on every Crew, each week you keep it (up to +6)']], text: 'Every Crew: +1 🛡 for each week you’ve had this, up to +6.'},

  /* ===== THE SET: loud. Holds the block, wins fights, lives with the heat ===== */
  'Trap Kitchen': { face: 'Alone: own $ ×2.',gang: 'set', kind: 'op', op: 'lab', cost: 4, mod: {loneMul: 2}, text: 'Industrial. With no links, its own $ doubles.'},
  'Pressure Cooker': { face: 'Big Base, hot.',gang: 'set', kind: 'op', op: 'lab', cost: 6, mod: {size: 1.4, heat: 3}, text: 'Industrial. 40% more Base.'},
  'Trap House': { face: 'Alone: own $ ×2.',gang: 'set', kind: 'op', op: 'stash', cost: 5, mod: {loneMul: 2}, text: 'House. With no links, its own $ doubles.'},
  'Re-Up Spot': { face: 'Takes 3 Labs.',gang: 'set', kind: 'op', op: 'stash', cost: 5, mod: {cut: [1.75, 2.25, 2.75], inn: [3, 4, 5]}, text: 'House. Takes 3 Labs in.'},
  'Corner Crew': { face: 'Fights back.',gang: 'set', kind: 'op', op: 'corner', cost: 5, mod: {street: [2.5, 3.5, 4.5], atk: 3, def: 4}, text: 'Corner. Fights back.'},
  'Hand-to-Hand': {gang: 'set', kind: 'op', op: 'corner', cost: 5, mod: {street: [3.5, 4.5, 5.5], heat: 2}, text: 'Corner. Big Street Value, more heat.'},
  'Day Ones': {gang: 'set', kind: 'op', op: 'crew', cost: 5, mod: {def: [4, 6, 8]}, text: 'House or corner. Guards every line in reach: no skim.'},
  'Shooters': { face: 'Built to fight.',gang: 'set', kind: 'op', op: 'crew', cost: 6, mod: {atk: [7, 9, 11], def: [1, 2, 3], cover: [1, 2, 3]}, text: 'House or corner. Guards every line in reach: no skim.'},
  'Strapped': { face: '+3 ⚔ here, and +1 heat.',gang: 'set', kind: 'enh', cost: 4, ex: {atk: 3, heat: 1}, glyph: 'fist', kw: [['sword', '+3', '⚔ here'], ['flame', '+1', 'heat here']], text: '+3 ⚔ here, +1 heat.'},
  'Eyes Out': { face: '+2 🛡 here, and 1 less heat.',gang: 'set', kind: 'enh', cost: 4, ex: {def: 2, heat: -1}, glyph: 'shield', kw: [['shield', '+2', '🛡 here'], ['flame', '−1', 'heat here']], text: '+2 🛡 here, −1 heat.'},
  'Fast Feet': { face: 'Links reach 1 hood further.',gang: 'set', kind: 'enh', cost: 5, fx: 'Express', glyph: 'car', kw: [['car', '+1', 'neighbourhood further to link']], text: 'Links one neighbourhood further.'},
  'Hype': { face: 'This seller: +1 Street Value, +1 heat.',gang: 'set', kind: 'enh', cost: 4, on: 'corner', ex: {street: 1, heat: 1}, glyph: 'target', kw: [['cash', '+1', 'Street Value here'], ['flame', '+1', 'heat here']], text: 'Seller: +1 Street Value, +1 heat.'},
  'Run Up': { face: 'Push a rival hood. Win: take it and loot.',gang: 'set', kind: 'move', cost: 4, tgt: 'rivalnb', fx: 'Push', text: 'Push a rival neighbourhood: ⚔3 plus your operations next door. Win: take it and loot. At home: +4 🛡 this week.'},
  'Hit': { face: 'Hit a rival spot nearby. Win: loot.',gang: 'set', kind: 'move', cost: 4, tgt: 'rop', text: 'Hit a rival spot next to your turf: ⚔4 plus half your ⚔ next door. Win: it’s gone, and you loot.'},
  'Hold the Block': { face: '+3 🛡 in one hood this week.',gang: 'set', kind: 'move', cost: 3, tgt: 'own', fx: 'Stand Firm', text: '+3 🛡 in one of your neighbourhoods this week.'},
  'Cool Off': { face: '2 less heat in one of your hoods.',gang: 'set', kind: 'move', cost: 3, tgt: 'nb', fx: 'Bribe', text: '−2 heat in one of your neighbourhoods.'},
  'Come Up': { face: '+1 level, up to 3.',gang: 'set', kind: 'upg', cost: 5, fx: 'Upgrade', text: '+1 level to an operation, up to 3.'},
  'Run the Block': { face: 'Corners on your turf: +1 Street Value.',gang: 'set', kind: 'conn', cost: 7, cx: [{k: 'street', op: 'corner', v: 1, when: 'held'}], glyph: 'flag', kw: [['cash', '+1', 'Street Value on Corners on your turf']], text: 'Corners on your turf: +1 Street Value.'},
  'Corner Store': { face: 'Every Corner: +0.5 Street Value.',gang: 'set', kind: 'conn', cost: 6, cx: [{k: 'street', op: 'corner', v: .5}], glyph: 'shop', kw: [['cash', '+½', 'Street Value at every Corner']], text: 'Every Corner: +0.5 Street Value.'},
  'Plug': { face: 'Every Lab: +$20 Base.',gang: 'set', kind: 'conn', cost: 7, cx: [{k: 'base', op: 'lab', v: 20}], glyph: 'flask', kw: [['cash', '+$20', 'Base at every Lab']], text: 'Every Lab: +$20 Base.'},
  'Rep': { face: 'Crew +1 ⚔ each week held, max +6.',gang: 'set', kind: 'conn', cost: 6, cx: [{k: 'atk', op: 'crew', grow: 1, max: 6}], glyph: 'fist', kw: [['sword', '+1', '⚔ on every Crew, each week you keep it (up to +6)']], text: 'Every Crew: +1 ⚔ for each week you’ve had this, up to +6.'},
  'Fresh Faces': { face: 'Pushes: +1 ⚔ for each Crew you run.',gang: 'set', kind: 'conn', cost: 7, glyph: 'fist', kw: [['sword', '+1', '⚔ on your Pushes for each Crew you run']], text: 'Your Pushes: +1 ⚔ for each Crew you run.'},
  'Bail Money': { face: 'Every second Warrant on you fails.',gang: 'set', kind: 'conn', cost: 6, glyph: 'badge', kw: [['badge', '½', 'of Warrants fail']], text: 'Every second Warrant on you fails.'},
};

/* ---------- gangs: 2 perks and 1 catch each, plus a shop line ---------- */
const GANG_BASE = {base: 60, lines: 3, raidAt: null, raidP: null, est: 0, reach: 1, maxLvl: 99, hitBest: 1, pastBoost: 1, frontHeat: 1, cutAdd: 0, atkAdd: 0, defAdd: 0, slotAdd: 0, sellerInnAdd: 0, stacksPerHeld: 0, shopOps: 0, opDiscount: 0, shopUpg: 0, shopMoves: 0, moveAtkAdd: 0, hitLoot: 1, cornerHeat: 0, heldStreet: 0, heldBonus: 0};
const GANGS = {
  cartel: {...GANG_BASE, name: 'The Cartel', boss: 'El Jefe', title: 'The Network', style: 'wide', base: 70, lines: 5, est: .45, defAdd: -1, raidP: .25, slotAdd: 1, sellerInnAdd: 1, maxLvl: 3, hitBest: 0, shopOps: 2, opDiscount: 1,   // weak spot: the rival (1 less 🛡); raids hit half as often
    perks: ['Labs: $70 Base, 5 lines each.', 'Links that ran last week add to your Cash: +90% for one, +180% for four.', 'Stashes take +1 link; sellers take +1 feed. Raids hit you half as often.'],
    catch: 'Operations max out at level 3, and have 1 less 🛡.', shop: 'The shop always has 2 operations, 1 stack cheaper.',
    deck: ['Cook Site', 'Cook Site', 'Cook Site', 'Drop House', 'Drop House', 'Plaza', 'Plaza', 'Plaza', 'Enforcer', 'Takeover', 'Lie Low', 'Expand']},
  family: {...GANG_BASE, name: 'The Family', boss: 'The Don', title: 'Made Men', style: 'tall', base: 95, lines: 2, pastBoost: 1, maxLvl: 10, frontHeat: 0, shopUpg: 2, cutAdd: .75,   // weak spot: the quota (slow, tall start)
    perks: ['Labs: $95 Base. Stashes cut +0.75.', 'Operations level up to 10.', 'Fronts make no heat.'],
    catch: 'Labs run only 2 lines. Rival Hits go for your highest-level operation.', shop: 'The shop always has 2 Upgrades.',
    deck: ['Back Kitchen', 'Back Kitchen', 'Cousin’s Place', 'Cousin’s Place', 'Cousin’s Place', 'Street Corner', 'Street Corner', 'Storefront', 'Soldier', 'Bribe', 'Make an Example', 'Promotion', 'Muscle In']},
  set: {...GANG_BASE, name: 'The Set', boss: 'Day One', title: 'The Block', style: 'loud', base: 92, lines: 3, raidAt: 4, heldBonus: .25, cutAdd: -.25,   // weak spot: heat (raids from heat 4) moveAtkAdd: 2, hitLoot: 2, shopMoves: 1,
    perks: ['Labs: $92 Base, 3 lines each.', 'Every neighbourhood you hold adds 25% to your Cash.', 'Your Pushes and Hits get +2 ⚔, and landed Hits loot double.'],
    catch: 'Stashes cut 0.25 less. Raids can hit you from heat 4.', shop: 'The shop always has a move.',
    deck: ['Trap Kitchen', 'Trap Kitchen', 'Trap House', 'Trap House', 'Corner Crew', 'Corner Crew', 'Hand-to-Hand', 'Day Ones', 'Run Up', 'Hit', 'Hold the Block', 'Come Up']},
};

/* ---------- map data: neighbourhoods, hops, sites ---------- */
const NB = {}, NBS = [], SITE = {}; let HOPS = {};
function init(data) {
  NBS.length = 0; for (const k in NB) delete NB[k]; for (const k in SITE) delete SITE[k];
  data.nbs.forEach(n => { NBS.push(n.id); NB[n.id] = {c: n.c, name: n.name, adj: new Set(), sites: []}; });
  data.edges.forEach(([a, b]) => { if (NB[a] && NB[b]) { NB[a].adj.add(b); NB[b].adj.add(a); } });
  HOPS = {}; for (const a of NBS) { const d = {[a]: 0}, q = [a]; while (q.length) { const x = q.shift(); for (const y of NB[x].adj) if (d[y] == null) { d[y] = d[x] + 1; q.push(y); } } HOPS[a] = d; }
  const F = data.sites_fields, busyAt = T.busyAt;
  data.sites.forEach(r => { const s = {}; F.forEach((f, i) => s[f] = r[i]); if (!NB[s.nb]) return; const ex = s.extra || {};
    const tier = ex.t === 'prime' ? 'prime' : s.stores200 >= busyAt ? 'busy' : s.main ? 'main' : 'quiet';
    const site = {id: s.id, nb: s.nb, x: s.x, y: s.y, kind: s.kind, tier, b: ex.b}; SITE[s.id] = site; NB[s.nb].sites.push(site); });
}
const hops = (a, b) => HOPS[a]?.[b] ?? 99;
// Labs need an industrial or commercial building (true industrial only: Family wins fell to 1% in testing); Crew a house or corner; Fronts a store or bar
const fitsSite = (op, s) => op === 'crew' ? (s.kind === 'house' || s.kind === 'corner') : op === 'front' ? (s.kind === 'store' || s.kind === 'bar') : OPS[op].site === s.kind;

/* ---------- roads: street graph and shortest routes (links follow the roads) ---------- */
const RD = {x: [], y: [], adj: [], ready: false};
function inArea(area, x, y, m) {   // area: rings [[x0, y0, x1, y1, ...]] in metres; inside any ring, or within m metres of an edge (boundary streets count)
  for (const r of area) { if (!r.bb) { r.bb = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < r.length; i += 2) { r.bb[0] = Math.min(r.bb[0], r[i]); r.bb[1] = Math.min(r.bb[1], r[i + 1]); r.bb[2] = Math.max(r.bb[2], r[i]); r.bb[3] = Math.max(r.bb[3], r[i + 1]); } }
    const b = r.bb; if (x < b[0] - m || x > b[2] + m || y < b[1] - m || y > b[3] + m) continue; let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      const dx = xj - xi, dy = yj - yi, L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / L2)); if (Math.hypot(xi + dx * u - x, yi + dy * u - y) < m) return true; }
    if (inside) return true; }
  return false; }
const ringsOf = (nbs, ids) => { const out = []; for (const id of ids) for (const poly of nbs[id].g) { const a = poly[0], r = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; r.push(x, y); } out.push(r); } return out; };   // raw map neighbourhoods (first point absolute, then deltas) → outer rings
function buildRoads(roads, sites, area = null) {   // roads: [{p: [x0, y0, dx, dy, ...]}]; sites: [[id, nb, x, y], ...] or site objects, to crop the graph; area: rings of the playable neighbourhoods, so links never leave downtown
  RD.x = []; RD.y = []; RD.adj = []; RD.ready = false; ROUTES.clear(); NEAREST.clear(); ROADLEN.clear();
  let bb = [1e9, 1e9, -1e9, -1e9]; for (const s of sites) { const x = s.x ?? s[2], y = s.y ?? s[3]; bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
  bb = [bb[0] - 900, bb[1] - 900, bb[2] + 900, bb[3] + 900];
  const segs = [], ends = [];
  roads.forEach((r, ri) => { const p = r.p; let x = p[0], y = p[1]; const pts = [[x, y]]; for (let i = 2; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; pts.push([x, y]); }
    if (!pts.some(([a, b]) => a >= bb[0] && a <= bb[2] && b >= bb[1] && b <= bb[3])) return;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (area && !inArea(area, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 25)) continue; segs.push({a, b, r: ri, t: [0, 1]}); }
    ends.push({p: pts[0], r: ri}, {p: pts[pts.length - 1], r: ri}); });
  const CS = 120, grid = new Map(), cells = (x0, y0, x1, y1) => { const out = []; for (let cx = Math.floor(Math.min(x0, x1) / CS); cx <= Math.floor(Math.max(x0, x1) / CS); cx++) for (let cy = Math.floor(Math.min(y0, y1) / CS); cy <= Math.floor(Math.max(y0, y1) / CS); cy++) out.push(cx + ',' + cy); return out; };
  segs.forEach((s, i) => cells(s.a[0], s.a[1], s.b[0], s.b[1]).forEach(k => (grid.get(k) || grid.set(k, []).get(k)).push(i)));
  const near = (x0, y0, x1, y1) => { const set = new Set(); cells(x0, y0, x1, y1).forEach(k => (grid.get(k) || []).forEach(i => set.add(i))); return set; };
  // 1) proper crossings
  segs.forEach((s, i) => { for (const j of near(s.a[0], s.a[1], s.b[0], s.b[1])) { if (j <= i) continue; const q = segs[j];
    const rx = s.b[0] - s.a[0], ry = s.b[1] - s.a[1], sx = q.b[0] - q.a[0], sy = q.b[1] - q.a[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) continue;
    const t = ((q.a[0] - s.a[0]) * sy - (q.a[1] - s.a[1]) * sx) / den, u = ((q.a[0] - s.a[0]) * ry - (q.a[1] - s.a[1]) * rx) / den;
    if (t > 1e-6 && t < 1 - 1e-6 && u > -1e-6 && u < 1 + 1e-6 || u > 1e-6 && u < 1 - 1e-6 && t > -1e-6 && t < 1 + 1e-6) { s.t.push(Math.max(0, Math.min(1, t))); q.t.push(Math.max(0, Math.min(1, u))); } } });
  // 2) streets that stop just short of another (T-junctions): snap the end onto the nearest segment
  const extra = [];
  for (const e of ends) { let best = null, bd = 30; for (const j of near(e.p[0] - 30, e.p[1] - 30, e.p[0] + 30, e.p[1] + 30)) { const q = segs[j]; if (q.r === e.r) continue;
      const sx = q.b[0] - q.a[0], sy = q.b[1] - q.a[1], L2 = sx * sx + sy * sy || 1, u = Math.max(0, Math.min(1, ((e.p[0] - q.a[0]) * sx + (e.p[1] - q.a[1]) * sy) / L2));
      const d = Math.hypot(q.a[0] + sx * u - e.p[0], q.a[1] + sy * u - e.p[1]); if (d < bd) { bd = d; best = [j, u]; } }
    if (best) { segs[best[0]].t.push(best[1]); const q = segs[best[0]]; extra.push([e.p, [q.a[0] + (q.b[0] - q.a[0]) * best[1], q.a[1] + (q.b[1] - q.a[1]) * best[1]]]); } }
  // 3) nodes (in km) and edges
  const key = new Map(), node = (x, y) => { const k = Math.round(x * 2) + ',' + Math.round(y * 2); let i = key.get(k); if (i == null) { i = RD.x.length; key.set(k, i); RD.x.push(x / 1000); RD.y.push(y / 1000); RD.adj.push([]); } return i; };
  const link = (a, b) => { if (a === b || RD.adj[a].some(e => e[0] === b)) return; const w = Math.hypot(RD.x[a] - RD.x[b], RD.y[a] - RD.y[b]); RD.adj[a].push([b, w]); RD.adj[b].push([a, w]); };
  for (const s of segs) { const ts = [...new Set(s.t.map(t => +t.toFixed(5)))].sort((a, b) => a - b); let prev = null;
    for (const t of ts) { const n = node(s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t); if (prev != null) link(prev, n); prev = n; } }
  for (const [p, q] of extra) link(node(p[0], p[1]), node(q[0], q[1]));
  RD.ready = true;
}
const NEAREST = new Map();
function nearestNode(x, y) { const k = x.toFixed(4) + ',' + y.toFixed(4); if (NEAREST.has(k)) return NEAREST.get(k);
  let b = -1, bd = 1e9; for (let i = 0; i < RD.x.length; i++) { if (!RD.adj[i].length) continue; const d = (RD.x[i] - x) ** 2 + (RD.y[i] - y) ** 2; if (d < bd) { bd = d; b = i; } } NEAREST.set(k, b); return b; }
const ROUTES = new Map();
function route(ax, ay, bx, by) {   // A* along streets, in km; falls back to a straight line
  if (!RD.ready) return [[ax, ay], [bx, by]];
  const k = [ax, ay, bx, by].map(v => v.toFixed(3)).join(); if (ROUTES.has(k)) return ROUTES.get(k);
  const s0 = nearestNode(ax, ay), t0 = nearestNode(bx, by); if (s0 < 0 || t0 < 0) return [[ax, ay], [bx, by]];
  const g = new Map([[s0, 0]]), from = new Map(), done = new Set(), H = [], P = [];
  const push = (pr, v) => { let i = H.length; H.push(v); P.push(pr); while (i) { const q = (i - 1) >> 1; if (P[q] <= P[i]) break; [H[q], H[i]] = [H[i], H[q]]; [P[q], P[i]] = [P[i], P[q]]; i = q; } };
  const pop = () => { const top = H[0], lv = H.pop(), lp = P.pop(); if (H.length) { H[0] = lv; P[0] = lp; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && P[l] < P[m]) m = l; if (r < H.length && P[r] < P[m]) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; [P[m], P[i]] = [P[i], P[m]]; i = m; } } return top; };
  push(Math.hypot(RD.x[s0] - bx, RD.y[s0] - by), s0);
  while (H.length) { const u = pop(); if (u === t0) break; if (done.has(u)) continue; done.add(u);
    for (const [v, w] of RD.adj[u]) { const ng = g.get(u) + w; if (ng < (g.get(v) ?? 1e9)) { g.set(v, ng); from.set(v, u); push(ng + Math.hypot(RD.x[v] - RD.x[t0], RD.y[v] - RD.y[t0]), v); } } if (done.size > 6000) break; }
  let out; if (s0 !== t0 && !from.has(t0)) out = [[ax, ay], [bx, by]];
  else { out = [[bx, by]]; let u = t0; while (u != null) { out.push([RD.x[u], RD.y[u]]); u = from.get(u); } out.push([ax, ay]); out.reverse(); }
  ROUTES.set(k, out); return out;
}
const pathLen = p => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
const ROADLEN = new Map();
function roadDist(sa, sb) {   // metres along the streets between two sites
  const k = sa < sb ? sa + ':' + sb : sb + ':' + sa; if (ROADLEN.has(k)) return ROADLEN.get(k);
  const a = SITE[sa], b = SITE[sb], d = RD.ready ? pathLen(route(a.x / 1000, a.y / 1000, b.x / 1000, b.y / 1000)) * 1000 : Math.hypot(a.x - b.x, a.y - b.y);
  if (RD.ready) ROADLEN.set(k, d); return d;
}
const sitePath = (sa, sb) => { const a = SITE[sa], b = SITE[sb]; return route(a.x / 1000, a.y / 1000, b.x / 1000, b.y / 1000); };

/* ---------- operation stats ---------- */
// G is the state either side passes in: {gang, week, ops: [{card, op, nb, site, lvl, enh}], conns, held, border, rivalNbs,
//   disabled, lowNb (Sets), routeAge {}, fullLine, priceWar}
function extend(k, x, L, gg) {   // levels past the table
  const last = x[x.length - 1], n = L - x.length + 1, pb = gg?.pastBoost || 1;
if (k === 'cut') return last + T.pastCut * pb * n; if (k === 'street') return last + T.pastStreet * pb * n;
  if (k === 'atk' || k === 'def') return last + 2 * n; return last + n; }
const FX = n => C[n]?.fx || n;   // the mechanic a card uses: each gang's own card can share one (every gang's Push pushes)
const hasFx = (G, f) => G.conns.some(n => FX(n) === f);
const SELLER = {corner: 1, front: 1};
function connAdd(G, o, k) {   // connections: lasting bonuses, some growing each week you keep them
  let r = 0; for (const n of G.conns) for (const x of C[n]?.cx || []) {
    if (x.k !== k || (x.op === 'seller' ? !SELLER[o.op] : x.op !== o.op)) continue;
    if (x.when === 'held' && !G.held.has(o.nb)) continue; if (x.when === 'line' && !new Set(G.fullLine || []).has(o.nb)) continue;
    r += x.grow ? Math.min(x.max, x.grow * Math.max(0, (G.week || 1) - (G.connAt?.[n] ?? G.week ?? 1))) : x.v; }
  return r; }
const enhAdd = (o, k) => o.enh.reduce((a, n) => a + (C[n]?.ex?.[k] || 0), 0);
function stat(G, o, k) {   // one operation's stat k at its level, with card mods, gang, enhancements and connections
  const base = OPS[o.op], m = C[o.card].mod || {}, L = o.lvl - 1, gg = GANGS[G.gang];
  const v = x => !Array.isArray(x) ? x : L < x.length ? x[L] : extend(k, x, L, gg); let r = v(m[k] ?? base[k] ?? 0);
  if (k === 'base') { const sz = m.size ?? base.size ?? 1; r = gg.base * sz * o.lvl + enhAdd(o, k) + connAdd(G, o, k); return r; }   // a Lab's Base: gang base × card size × level, plus Base from cards
  if (k === 'out' && o.op === 'lab') return gg.lines + enhAdd(o, k) + connAdd(G, o, k);   // a Lab runs its gang's line count
  if (k === 'cut') r += gg.cutAdd;
  if (k === 'street') r += T.district.street + (o.nb === T.district.hot ? T.district.hotStreet : 0) + (T.siteStreet[SITE[o.site]?.tier] || 0) + (G.held.has(o.nb) ? T.turfStreet + (o.op === 'corner' ? gg.heldStreet || 0 : 0) : 0) + (o.op === 'front' ? gg.frontStreet || 0 : 0)
    + (G.priceWar && o.op !== 'front' && (G.priceWar === 'all' || G.border.has(o.nb)) ? 1 : 0);
  if (k === 'heat') { if (o.op === 'front') r = gg.frontHeat; if (o.op === 'corner') r += gg.cornerHeat; if (o.op === 'crew' && stat(G, o, 'atk') >= 6) r = 1; }
  if (k === 'inn' && SELLER[o.op]) r += gg.sellerInnAdd;
  if ((k === 'inn' || k === 'out') && o.op === 'stash') r += gg.slotAdd;
  if (k === 'def') r += gg.defAdd;
  if (k === 'atk') r += gg.atkAdd;
  r += enhAdd(o, k) + connAdd(G, o, k);
  return k === 'heat' ? Math.max(0, r) : r;
}
const reachOf = (G, o) => GANGS[G.gang].reach + (o.enh.some(n => FX(n) === 'Express') ? 1 : 0);
const inReach = (G, a, b) => hops(a.nb, b.nb) <= Math.max(reachOf(G, a), reachOf(G, b));
const lvlCap = (gang, card) => C[card].past ? GANGS[gang].maxLvl : Math.min(T.lvlCapBase, GANGS[gang].maxLvl);

/* ---------- the night: chips × mult ---------- */
// No units (Dec 23): every line pays Lab Base × Stash cut × Street Value in full, with no splitting. A Lab runs up to its gang's line count
// (its 'out'); a Stash takes 'inn' Labs and feeds 'out' sellers; a seller takes 'inn' feeds. Every operation also earns its own hand
// (chips × its own mult), linked or not, so adding an operation can only add Cash. dry === 'plan' counts every link as established.
const hand = (G, o, linked) => { const lm = C[o.card].mod?.loneMul || 1, k = !linked && hasFx(G, 'Fence') ? 2 : 1;   // Fence: unlinked operations earn double
  if (o.op === 'lab') return stat(G, o, 'base') * (linked ? 1 : lm) * k;
  if (o.op === 'stash') return T.chips.stash * stat(G, o, 'cut') * (linked ? 1 : lm) * k;
  if (o.op === 'crew') return T.chips.crew * o.lvl * k;
  return T.chips[o.op] * stat(G, o, 'street') * k; };
function night(G, dry) {   // plan the lines a few ways and keep the one that pays most, so adding an operation never lowers Cash
  // fresh: every line from scratch · loyal: last week's lines first (they carry growth and the Cartel's bonus) · sit out: the newest operations stay unlinked and earn only their own $
  let best = netPlan(G, dry, false, null); const aged = Object.keys(G.routeAge || {}).length > 0;
  const tryPlan = (loyal, sit) => { const r = netPlan(G, dry, loyal, sit); if (r.cash > best.cash) best = r; };
  if (aged) tryPlan(true, null);
  const sit = new Set(); for (const o of G.ops.filter(o => !o.age && o.op !== 'crew').sort((a, b) => (b.seq || 0) - (a.seq || 0))) { sit.add(o); tryPlan(false, sit); if (aged) tryPlan(true, sit); }   // newest first: each step is the board as it was before that operation
  return best;
}
function netPlan(G, dry, loyal, sit) {
  const ops = G.ops, labs = ops.filter(o => o.op === 'lab'), stashes = ops.filter(o => o.op === 'stash'), sellers = ops.filter(o => o.op === 'corner' || o.op === 'front'), crews = ops.filter(o => o.op === 'crew');
  const off = o => G.disabled.has(o) || G.lowNb.has(o.nb), dist = (a, b) => roadDist(a.site, b.site), idle = o => off(o) || !!sit?.has(o);
  // crew cover: a Crew guards every operation in its reach (no skim)
  const covered = new Set(), coverBy = new Map();
  for (const c of crews) { if (off(c)) continue; for (const o of ops) if (o !== c && o.op !== 'crew' && inReach(G, c, o) && !covered.has(o)) { covered.add(o); coverBy.set(o, c); } }
  const skimOf = (a, b) => (covered.has(a) || covered.has(b)) ? 0 : (G.rivalNbs.has(a.nb) || G.rivalNbs.has(b.nb) || (a.nb !== b.nb && (G.border.has(a.nb) || G.border.has(b.nb)))) ? T.skimBorder : T.skim;
  const age = (a, b) => G.routeAge?.[a.site + '>' + b.site] || 0, buffK = GANGS[G.gang].linkBuff ?? T.linkBuff, kOf = (a, b) => (1 - skimOf(a, b)) * (1 + buffK * age(a, b));
  const st = c => stat(G, c, 'street'), cut = x => stat(G, x, 'cut'), courier = c => hasFx(G, 'Courier Network') ? (st(c) + 1) / st(c) : 1;
  // every possible line, valued in full; the best lines take the slots first
  const cand = [];
  for (const l of labs) { if (idle(l)) continue; const B = stat(G, l, 'base');
    for (const c of sellers) if (!idle(c) && inReach(G, l, c)) cand.push({l, x: null, c, B, v: B * st(c) * courier(c) * kOf(l, c), d: dist(l, c)});
    for (const x of stashes) if (!idle(x) && inReach(G, l, x)) { const k1 = kOf(l, x) * cut(x);
      for (const c of sellers) if (!idle(c) && inReach(G, x, c)) cand.push({l, x, c, B, v: B * k1 * st(c) * kOf(x, c), d: dist(l, x) + dist(x, c)}); } }
  const old = p => !loyal ? 0 : p.x ? +(age(p.l, p.x) > 0 && age(p.x, p.c) > 0) : +(age(p.l, p.c) > 0);
  cand.sort((p, q) => old(q) - old(p) || q.v - p.v || p.d - q.d || p.l.site - q.l.site || (p.x?.site || 0) - (q.x?.site || 0) || p.c.site - q.c.site);
  const slotsIn = new Map(), slotsOut = new Map();
  for (const l of labs) slotsOut.set(l, off(l) ? 0 : stat(G, l, 'out'));
  for (const x of stashes) { slotsIn.set(x, off(x) ? 0 : stat(G, x, 'inn')); slotsOut.set(x, off(x) ? 0 : stat(G, x, 'out')); }
  for (const c of sellers) slotsIn.set(c, off(c) ? 0 : stat(G, c, 'inn'));
  const slotMax = new Map(ops.map(o => [o, [slotsIn.get(o) || 0, slotsOut.get(o) || 0]]));   // [in, out] before pairing, for the slot pips on the map
  const link = new Map(), key = (a, b) => a.site + '>' + b.site;
  const can = (a, b) => link.has(key(a, b)) || ((a.op === 'lab' || slotsOut.get(a) > 0) && slotsIn.get(b) > 0);
  const use = (a, b, kind) => { if (link.has(key(a, b))) return link.get(key(a, b)); const L = {a, b, kind, mult: kind === 'cut' ? cut(b) : st(b), skim: skimOf(a, b), units: 0, cash: 0}; link.set(key(a, b), L); if (a.op !== 'lab') slotsOut.set(a, slotsOut.get(a) - 1); slotsIn.set(b, slotsIn.get(b) - 1); return L; };
  const chosen = [];
  for (const p of cand) { if (slotsOut.get(p.l) <= 0) continue;
    if (p.x ? !(can(p.l, p.x) && can(p.x, p.c)) : !can(p.l, p.c)) continue;
    const ls = p.x ? [use(p.l, p.x, 'cut'), use(p.x, p.c, 'sell')] : [use(p.l, p.c, 'sell')]; for (const L of ls) { L.cash += p.v; L.units += p.B; }
    slotsOut.set(p.l, slotsOut.get(p.l) - 1); chosen.push(p); }
  // count the night
  let est = 0, cash = 0, baseSum = 0, baseCut = 0; const seen = new Set(), used = new Set(), cashOf = new Map(), thru = new Map(), add = (m, o, v) => m.set(o, (m.get(o) || 0) + v);
  for (const k of link.keys()) { seen.add(k); if ((G.routeAge?.[k] || 0) >= 1 || dry === 'plan') est++; }
  for (const p of chosen) { cash += p.v; baseSum += p.B; baseCut += p.B * (p.x ? cut(p.x) : 1); add(cashOf, p.c, p.v); for (const o of [p.l, p.x, p.c]) if (o) { used.add(o); add(thru, o, p.v); } }
  let lone = 0; const loneOf = new Map();   // every operation's own hand
  for (const o of ops) { if (off(o)) continue; const v = hand(G, o, used.has(o)); lone += v; loneOf.set(o, v); }
  const bonus = GANGS[G.gang].est * (T.estCurve === 'sqrt' ? 2 * Math.sqrt(est) : est) + (GANGS[G.gang].heldBonus || 0) * G.held.size;   // Cartel: established links; the Set: neighbourhoods held
  cash = cash * (1 + bonus) + lone;
  const full = new Set(); let lines = 0; for (const p of chosen) if (p.x) { full.add(p.x.nb); lines++; }
  const worth = new Map(); for (const o of ops) worth.set(o, (thru.get(o) || 0) * (1 + bonus) + (loneOf.get(o) || 0));
  // product, sold: for the count (Base × Cut × Street Value = Cash): product = Base sent + hands, sold × unit = Base × cut + hands
  return {est, cash: Math.round(cash), product: baseSum + lone, sold: baseCut / T.unit, routes: link.size, stock: new Map(), lone, fence: 0, full, lines, covered, coverBy, cashOf, loneOf, seen, links: [...link.values()], dry: [], bonus, worth, slotMax, slotLeft: new Map(ops.map(o => [o, [slotsIn.get(o) || 0, slotsOut.get(o) || 0]])), chosen};
}

/* ---------- heat ---------- */
function heatGain(G, stock) {   // this week's heat added per neighbourhood
  const h = {}, gg = GANGS[G.gang];
  for (const o of G.ops) h[o.nb] = (h[o.nb] || 0) + (stat(G, o, 'heat') + T.lvlHeat * Math.max(0, o.lvl - 3)) / T.heatGainDiv;
  if (hasFx(G, 'Defence Attorney')) for (const nb of G.fullLine || []) h[nb] = (h[nb] || 0) - 1;
  return h; }

const API = {T, FX, hasFx, DISTRICTS, setDistrict, setDistricts, OPS, OP_NAME, C, GANGS, NB, NBS, SITE, RD, init, hops, fitsSite, buildRoads, ringsOf, inArea, route, roadDist, sitePath, nearestNode, stat, extend, reachOf, inReach, lvlCap, night, heatGain, hand};
if (typeof module === 'object' && module.exports) module.exports = API; else root.Rules = API;
})(typeof window !== 'undefined' ? window : globalThis);
/* ===================================================================
   DOWNTOWN v3 — game layer on top of the Winnipeg map.
   The economy runs in rules.js, the same file the balance simulator (sim/v2) runs. Data-driven:
   RULES (run settings) and CARDS (card table) come from rules.js,
   game_downtown.json (neighbourhoods, graph, real sites).
   Art: pixel sprites, card frames and gang pieces from the Downtown art library (art/, positions in 15_art.js).
   Map: the map chat's build (src/map_index.html → map.js, map.css), drawing Downtown from pre-drawn tiles (baked/) with live drawing as the fallback.
   Parts: 00 core · 10 engine · 15 art · 20 ui · 30 night · 40 hud · 45 roads · 46-48 audio (audio chat) · 50 input · 60 screens · 70 draw · 90 boot.
   =================================================================== */
(() => {
'use strict';
const $ = id => document.getElementById(id);

/* ---------------- rules: numbers come from rules.js (shared with the simulator); these are the game's own settings ---------------- */
const RT = Rules.T;
const RULES = {
  weeks: RT.quotas.length, basePay: .06, draw: RT.draw, hand: RT.hand0, handMax: RT.handMax, basePlays: RT.plays, playCost: 1, plays: 2, startNbs: 3, ocStart: 3, opsPerNb: RT.maxOps, grace: 2,
  quotas: RT.quotas, ocLoseAt: RT.rival.loseAt, rBase: .8, rWeek: .2, rHere: .5, rNear: .15, rAtk: .5, rHeat: .35, rRaidAt: 5,
  warsMax: 2, warEdge: 3, cool: RT.cool, homeCool: RT.homeCool, heatMax: RT.heatMax, raidAt: RT.raidAt, raidP: RT.raidP, warrantHeat: RT.warrantAt, warrantP: RT.warrantP,
  stackBase: RT.stacks.meet, overStep: RT.stacks.overStep, overCap: RT.stacks.overMax, intPer: RT.stacks.perHeld, intCap: RT.stacks.heldMax, stacksStart: RT.stacks.start,
  rerolls: [1, 2, 3, 5, 10, 20], offers: 4, connSlots: 4, ocBase: 2.0, ocGrowth: 0.25,
};

/* ---------------- cards: built from rules.js (mechanics and text live there) ---------------- */
const KIND_CLS = {op: 'op', move: 'move', upg: 'upg', enh: 'upg', conn: 'conn'};
const SITE_OF = {lab: ['industrial'], stash: ['house'], corner: ['corner'], front: ['store', 'bar'], crew: ['house', 'corner']};
const CARDS = {};
for (const [name, c] of Object.entries(Rules.C)) {
  const o = c.op ? Rules.OPS[c.op] : null, m = c.mod || {}, at = k => (m[k] ?? o?.[k]), first = k => { const v = at(k); return Array.isArray(v) ? v[0] : v; };
  const stat = c.kind !== 'op' ? (c.kind === 'move' ? 'Move' : c.kind === 'conn' ? 'Connection' : c.kind === 'upg' ? 'Upgrade' : 'Enhancement')
    : c.op === 'lab' ? 'Lab' : c.op === 'stash' ? `Cut ×${first('cut')}` : c.op === 'crew' ? `⚔${first('atk')} 🛡${first('def')}` : `Street Value ×${first('street')}`;
  CARDS[name] = {name, title: c.title || name, cls: KIND_CLS[c.kind], kind: c.kind, op: c.op || null, price: c.cost, gang: c.gang || null, rarity: c.gang ? 'gang' : 'common', tgt: c.tgt || null,
    site: c.op ? SITE_OF[c.op] : [], tags: c.kind === 'enh' ? ['Enhancement'] : c.kind === 'upg' ? ['Upgrade'] : c.kind === 'conn' ? ['Connection'] : [], stat, text: c.text};
}
const FXN = n => Rules.FX(n);   // a card's mechanic: each gang has its own Push, Hit, Upgrade… that work the same way
const rivalCards = (f = () => true) => Object.values(CARDS).filter(c => c.gang === G.rival && f(c)).map(c => c.name);   // the rival's cards: a shop slot, and spoils from Hits and wars
const CLS = {op:['Operation','#5b8def'], move:['Move','#e8c14e'], upg:['Upgrade','#a374d6'], conn:['Connection','#e46fb0']};
const GANG = () => Rules.GANGS[G?.gang || 'cartel'];
const GANG_COL = {cartel: '54,181,176', family: '208,64,90', set: '138,79,208'};   // teal and crimson: turf, the Control pie and operation icons; police keep blue and red
const meCol = () => GANG_COL[G?.gang || 'cartel'], themCol = () => GANG_COL[G?.rival || 'family'];
const nameOf = card => Rules.C[card]?.skin?.[G?.gang] || CARDS[card]?.title || card;   // each gang calls the same job by its own name
const GANG_HEX = {cartel: '#36b5b0', family: '#d0405a', set: '#8a4fd0'}, cardCol = name => CARDS[name]?.cls === 'op' ? GANG_HEX[CARDS[name].gang || G?.gang || 'cartel'] : CLS[CARDS[name]?.cls]?.[1] || '#888';   // operation cards wear the gang's colour
const STAGE = {lab: 'S1 · Base', stash: 'S2 · Cut', corner: 'S3 · Street', front: 'S3 · Street', crew: 'Protect'};

/* ---------------- data ---------------- */
/* the city (Dec 23): one game for any city. build.py --city <id> writes window.CITY_CFG from data/<id>/city.json; with none, this is Winnipeg as before */
const CITY = (() => { const c = typeof window !== 'undefined' && window.CITY_CFG; if (!c) return {id: 'winnipeg', name: 'Winnipeg', mapData: 'winnipeg_map_data.json', defaultDistrict: 'downtown', titleArt: true,
    game: k => `game_${k}.json`, folder: k => k, pixel: ['downtown', 'stvital'], manifest: (k, season) => `pixel/${k}/manifest.json`, pixFile: (k, f, season) => (f.endsWith('_nb.png') || season !== 'winter' ? `pixel/${k}/` : /^[VD]/.test(f) ? 'pixel/winter/both/' : `pixel/winter/${k}/`) + f};
  const by = {}; for (const d of c.districts) by[d.key] = d;   // key: letters only (the rules and saves); folder: the map files' id, hyphens kept
  return {id: c.id, name: c.name, late: c.late, mapData: c.mapData, defaultDistrict: c.defaultDistrict, titleArt: false, titleImage: c.titleImage, cityView: c.cityView, districts: c.districts,
    game: k => (by[k] || by[c.defaultDistrict]).game, folder: k => by[k]?.folder || k, pixel: c.districts.filter(d => d.pixel).map(d => d.key),
    manifest: (k, season) => c.manifest.replace('{district}', by[k]?.folder || k).replace('{season}', season || 'summer'), pixFile: null};   // file names come from each manifest's "files"
})();
const pixName = () => CITY.folder(DIST);
if (CITY.districts) Rules.setDistricts(CITY.districts);
let DIST = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('district')) || CITY.defaultDistrict, D, NBD = {}, IDS = [], ADJL = {}, ADJB = {}, SITES = [], BYNB = {};
const adj = i => new Set([...ADJL[i], ...ADJB[i]]);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function loadData(d) {   // a district's data file; called again to switch district in place (no page reload)
  IDS.length = 0; for (const o of [NBD, ADJL, ADJB, BYNB]) for (const k in o) delete o[k];
  D = d; Rules.init(d);   // the shared rules read the same data file
  DIST = d.district.toLowerCase().replace(/[^a-z]/g, ''); Rules.setDistrict(DIST);   // the district's one rule
  d.nbs.forEach(n => { NBD[n.id] = n; IDS.push(n.id); ADJL[n.id] = new Set(); ADJB[n.id] = new Set(); BYNB[n.id] = []; });
  d.edges.forEach(([a, b, k]) => { (k === 'bridge' ? ADJB : ADJL)[a].add(b); (k === 'bridge' ? ADJB : ADJL)[b].add(a); });
  SITES = d.sites.map(r => Object.assign({id: r[0], nb: r[1], x: r[2], y: r[3], kind: r[4], homes200: r[5], stores200: r[6], main: !!r[7]}, r[8] || {}));
  SITES.forEach(s => { if (s.kind === 'industrial') { s.hwy = !!s.hw; s.big = !!s.big; } BYNB[s.nb].push(s); });
}

/* ---------------- RNG ---------------- */
let RS = 1;
const rnd = () => { RS |= 0; RS = RS + 0x6D2B79F5 | 0; let t = Math.imul(RS ^ RS >>> 15, 1 | RS); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const BOSS_TXT = w => { const m = fmt(sched(w)), L = G?.gang === 'set' ? [
  `Week one. ${m} by Sunday. We eat or we don’t.`, `Good. ${m} this week. Stay on the block.`, `They know our name now. ${m}.`, `${m}. Nobody moves on us.`,
  `${m} Sunday. Hold it down.`, `Loud is fine. Broke isn’t. ${m}.`, `Every corner ours. ${m}.`, `${m}. Day ones only.`] : G?.gang === 'family' ? [
  `Week one. ${m} by Sunday. Keep it quiet.`, `Good start. ${m} this week. Respect the arrangement.`, `People are talking about you. Good. ${m}.`, `${m}. The family eats first.`,
  `${m} Sunday. Don’t make me come downtown.`, `Business is business. ${m}.`, `Fronts clean, books clean. ${m}.`, `I want every block paying. ${m}.`] : [
  `Week one. ${m} by Sunday. Don’t disappoint me.`, `Not bad. ${m} this week.`, `The network grows or you go. ${m}.`, `More routes, more money. ${m}.`,
  `${m}. My partners are watching.`, `Spread out. ${m} by Sunday.`, `I want every corner moving. ${m}.`, `${m} Sunday. No excuses.`];
  return L[w <= 3 ? w - 1 : 3 + (w % 5)] || L[0]; };
const tip = (msg, x, y) => { if (UI.tips) (x != null ? toastAt(msg, x, y) : toast(msg)); };   /* guidance and reasons: shown only with Tips on (How to play covers them) */
function phone(from, msg) {
  if (UI.instant) return; const el = $('gPhone'); const t = new Date(2026, 0, 1, 21 + (G?.week || 0) % 3, (G?.week || 1) * 7 % 60), hm = `${t.getHours() % 12 || 12}:${String(t.getMinutes()).padStart(2, '0')}`;
  el.innerHTML = `<div class="ph-sb"><span>${hm}</span><span class="ph-ic"><i></i><i></i><i></i><i></i><b></b></span></div>
    <div class="ph-top"><img class="ph-av" alt="" src="art/gangs/${G?.gang || 'cartel'}-emblem.png"><b>${from}</b></div>
    <div class="ph-ts">Today ${hm} PM</div>
    <div class="ph-row"><div class="ph-dots"><i></i><i></i><i></i></div><div class="ph-b" hidden>${msg}</div></div>`;
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); SFX.buzz(); clearTimeout(UI.phT); clearTimeout(UI.phT2);
  UI.phT2 = setTimeout(() => { el.querySelector('.ph-dots')?.remove(); const bb = el.querySelector('.ph-b'); if (bb) bb.hidden = false; }, 700);
  UI.phT = setTimeout(() => el.classList.remove('on'), 6200); el.onclick = () => { clearTimeout(UI.phT); el.classList.remove('on'); };
}
const stk = n => `<span class="stk">${svg('stack')}${Math.round(n)}</span>`;  // the spending currency: whole stacks of cash
const usd = v => '$' + Math.floor(v).toLocaleString('en-US');  /* whole dollars, for totals set against the quota: a near miss never rounds up to it */
const fmt = v => { const a = Math.abs(v), s = v < 0 ? '−' : ''; return s + '$' + (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M' : a >= 1e4 ? Math.round(a / 1e3) + 'K' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : Math.round(a)); };

/* ---------------- state ---------------- */
/* ---- engine: state, the week's Cash (calc, via rules.js), rivals, threats, weeks, plays and previews ---- */
let G = null;
const F = () => G.flags;
const held = () => IDS.filter(i => G.nb[i].owner === 'me');
const opsIn = i => Object.values(G.ops).filter(o => o.nb === i);
const sched = (w = G.week) => RULES.quotas[w - 1];
const quota = () => G.nextQ ?? sched();
function log(t) { if (typeof QUIET !== 'undefined' && QUIET) return; G.log.push(`Wk ${G.week}: ${t}`); }

/* ---------------- placing operations ---------------- */
const RSITE = s => Rules.SITE[s.id] || s;
function eligible(name, s) { const c = CARDS[name]; return !!c.op && Rules.fitsSite(c.op, RSITE(s)); }
function siteScore(name, s) {   // prefer the site that sells best or links best
  const op = CARDS[name].op, tier = RSITE(s).tier, tv = {quiet: 0, main: 1, busy: 2, prime: 3}[tier] || 0;
  if (op === 'corner' || op === 'front') return 10 + 10 * tv;
  const mine = Object.values(G.ops); if (!mine.length) return 10 - tv;
  const d = Math.min(...mine.map(o => Math.hypot(SITES[o.site].x - s.x, SITES[o.site].y - s.y)));   // near your other operations
  return 10 - d / 100 - tv;
}
function siteOptions(name, i, n = 3) {
  if (opsIn(i).length >= RULES.opsPerNb) return [];
  return BYNB[i].filter(s => !G.ops[s.id] && !G.rops?.[s.id] && eligible(name, s)).sort((a, b) => siteScore(name, b) - siteScore(name, a)).slice(0, n);
}
const NEEDS = {lab: 'industrial or commercial building', stash: 'house', corner: 'street corner', front: 'store or bar', crew: 'house or street corner'};
function placeReason(name, i) {   // why an operation can't go in neighbourhood i
  const st = G.nb[i], n = NBD[i].name, need = NEEDS[CARDS[name].op] || 'site';
  if (st.owner === 'oc') return `${RV().The} hold ${n}. Push them out first.`;
  if (st.owner !== 'me') return `You don’t run ${n} yet. Fill a neighbouring neighbourhood first.`;
  if (opsIn(i).length >= RULES.opsPerNb) return `${n} already has ${RULES.opsPerNb} operations.`;
  return BYNB[i].some(x => eligible(name, x)) ? `Every ${need} in ${n} is already in use.` : `No ${need} in ${n}.`;
}
function place(name, sid) {
  const s = SITES[sid];
  G.ops[sid] = {card: name, site: sid, nb: s.nb, lvl: 1, upg: [], crew: null, weeks: 0, seq: G.opSeq = (G.opSeq || 0) + 1};
  if (G.phase === 'play' && !G.nb[s.nb].owner) { G.nb[s.nb].owner = 'me'; if (!QUIET) tip(`You move into <b>${NBD[s.nb].name}</b>.`); }   // opening in an empty neighbour claims it
}

/* ---------------- turf ---------------- */
const rFull = i => ropsIn(i).length >= 3, mFull = i => opsIn(i).length >= 3;   // a full neighbourhood: three running operations
const claimNeed = () => 3;
const claimable = i => !G.nb[i].owner && [...adj(i)].some(k => G.nb[k].owner === 'me' && opsIn(k).length >= claimNeed());   // an empty neighbour of a full neighbourhood: open an operation there to take it
function borderWars() {   // tonight's fights: each of your full neighbourhoods against a full rival neighbourhood next door (at most two a night)
  const out = [], used = new Set();
  for (const j of IDS) { if (G.nb[j].owner !== 'oc') continue; const i = [...adj(j)].find(k => G.nb[k].owner === 'me' && !used.has(k) && (mFull(k) || rFull(j))); if (i == null) continue; used.add(i); out.push([i, j, mFull(i) ? 'me' : 'oc']); if (out.length >= RULES.warsMax) break; }
  return out; }
function rollWar(i, j, by = 'me') {   // a border fight, no dice: totals decide, the attacker needs an edge of warEdge, ties go to the defender
  const e = RULES.warEdge, me = by === 'me' ? attack(j) : defence(i), them = by === 'me' ? ocDef(j) + e : ocAtk(i) + e, win = by === 'me' ? me > them : me >= them;
  return {me, them, win, p: win ? 1 : 0}; }
function resolveWar(i, j, by = 'me', R0 = null) {   // a full side attacks across the border; the loser's weakest site drops a level; a side emptied loses the neighbourhood
  if (G.nb[i].owner !== 'me' || G.nb[j].owner !== 'oc') return null;
  const {me, them, win} = R0 || rollWar(i, j, by); G.stats.wars = (G.stats.wars || 0) + 1; if (win) G.stats.warsWon = (G.stats.warsWon || 0) + 1;
  if (win) { const r = ropsIn(j).sort((a, b) => a.lvl - b.lvl)[0]; if (r) { r.lvl--; if (r.lvl <= 0) delete G.rops[r.site]; } if (!ropsIn(j).length) { G.nb[j].owner = 'me'; G.events.push(`Turf war: you take <b>${NBD[j].name}</b>.`); } else G.events.push(`Turf war on the ${NBD[j].name} border: you win ${num(me)} to ${num(them)}. Their spot drops a level.`); }
  else { const o = opsIn(i).sort((a, b) => a.lvl - b.lvl)[0]; if (o) levelDown(o); if (!opsIn(i).length) { G.nb[i].owner = 'oc'; G.events.push(`<b class="bad">Turf war: they take ${NBD[i].name}.</b>`); } else G.events.push(`<b class="bad">Turf war on the ${NBD[i].name} border: you lose ${num(me)} to ${num(them)}.</b> Your weakest operation drops a level.`); }
  checkOcBroken(); return {me, them, win}; }
/* ---------------- boss weeks: all-out war ---------------- */
const raidAt = () => GANG()?.raidAt ?? RULES.raidAt, raidP = () => GANG()?.raidP ?? RULES.raidP;   // a gang's own exposure to raids (the Set: from heat 4; the Cartel: half as often)
const bossWeek = (w = G?.week) => !!RT.war && w > 0 && w % RT.war.every === 0;
const rivalBoss = () => Rules.GANGS[G.rival].boss;
const nbDef = i => sumStat(opsIn(i), 'def');
const rivalGone = () => !!G && !IDS.some(i => G.nb[i].owner === 'oc');
const revengeWeek = () => { const e = RT.war.every, w = G.bossDone ? G.week + 1 : G.week, n = Math.ceil(w / e) * e; return n <= RULES.weeks ? n : null; };   // cleared off the map, the rival comes back for the next war
function warTotals() {   // every operation you hold (⚔ + 1.5 × 🛡) against the rival's whole turf (each neighbourhood's base and its spots' levels) and its weekly attack
  const B = board(), W = RT.war, oc = IDS.filter(i => G.nb[i].owner === 'oc');
  const ops = B.ops.reduce((a, o) => a + Rules.stat(B, o, 'atk') + W.defW * Rules.stat(B, o, 'def'), 0), firm = Object.keys(F().standFirm || {}).length ? 3 : 0, push = F().pushWon ? 4 : 0;
  const turf = W.k * oc.reduce((a, j) => a + ocBase() + ropsIn(j).reduce((t, r) => t + r.lvl, 0), 0), atk = (RT.rival.atk0 + RT.rival.atkWk * G.week + Rules.GANGS[G.rival].atkAdd) * ramp();
  const wc = RV().warCurve || [0, 0], army = Math.max(0, wc[0] + wc[1] * G.week), me = ops + firm + push, them = (turf + atk + army) * (G.week === W.every ? W.first || 1 : 1);   // the first war is the rival testing you: gentler   // army: the rival's own build-up, on its gang's curve
  return {me, them, win: me > them, margin: me - them, ops, firm, push, turf, atk, army, nOc: oc.length};   // no dice: the bigger total wins, ties go to the rival
}
function warStakes() {   // what each side stands to lose: their weakest neighbourhoods, your weakest (with operations in them)
  const W = RT.war, theirs = IDS.filter(j => G.nb[j].owner === 'oc').sort((a, b) => ropSum(a) - ropSum(b)).slice(0, W.take);
  const mine = held().filter(i => opsIn(i).length).sort((a, b) => nbDef(a) - nbDef(b)).slice(0, W.take);
  return {theirs, mine, loot: Math.round(W.loot * quota())};
}
function resolveBossWar(R0 = null) {   // fought before the count: the result changes this week's Cash
  const t = warTotals(), s = warStakes(), win = t.win, W = RT.war, nm = i => NBD[i].name, P = `${num(t.me)} to ${num(t.them)}`;
  G.stats.wars = (G.stats.wars || 0) + 1; if (win) G.stats.warsWon = (G.stats.warsWon || 0) + 1;
  if (win) { s.theirs.forEach(j => { ropsIn(j).forEach(r => killRop(r.site)); G.nb[j].owner = 'me'; }); const cash = addLoot(W.loot); G.cash += W.stacks; addSpoils(3, 'Won the war');
    G.events.push(`<b class="ok">You win the war with ${rivalBoss()}</b> (${P})${s.theirs.length ? `: ${s.theirs.map(nm).join(' and ')} are yours` : ''}. Loot ${fmt(cash)} and ${W.stacks} stacks.`); }
  else { const lost = []; s.mine.forEach(i => { opsIn(i).forEach(o => levelDown(o)); if (!opsIn(i).length) { G.nb[i].owner = 'oc'; G.stats.nbLost++; rPlace(i); lost.push(nm(i)); } });
    G.events.push(`<b class="bad">You lose the war with ${rivalBoss()}</b> (${P}). Your operations in ${s.mine.map(nm).join(' and ') || 'your turf'} drop a level${lost.length ? `; they take ${lost.join(' and ')}` : ''}.`); }
  G.lastWar = {week: G.week, win, me: t.me, them: t.them};
  checkOcBroken(); return t;
}
/* every neighbourhood's holder as a gang slot (1 Cartel, 2 Family, … as in the terrain kit; 0 nobody), for the pixel map's turf layer */
const GANG_SLOT = {cartel: 1, family: 2, bikers: 3, set: 4, prairies: 5, syndicate: 6};
function turfSlots() { const out = {}; for (const i of IDS) { const o = G.nb[i].owner; out[i] = o === 'me' ? GANG_SLOT[G.gang] : o === 'oc' ? GANG_SLOT[G.rival] : 0; } return out; }
const homeTurf = i => G.nb[i].owner === 'me' && ![...adj(i)].some(j => G.nb[j].owner === 'oc');
const coolOf = i => (homeTurf(i) ? RULES.homeCool : RULES.cool) + RT.district.cool;
const heatNext = (i, add) => Math.max(0, Math.min(RULES.heatMax, Math.round(G.nb[i].heat + add)) - coolOf(i));   // this week's heat lands, then cools

/* ---------------- the week's Cash: Base Value × Cut × Street Value, from rules.js ---------------- */
function board() {   // the state the shared rules read, built from the game's state
  const H = new Set(held()), oc = new Set(IDS.filter(i => G.nb[i].owner === 'oc')), ops = [], bySite = {};
  for (const o of Object.values(G.ops)) { const r = {card: o.card, op: CARDS[o.card].op, nb: o.nb, site: o.site, lvl: o.lvl, enh: o.upg, age: o.weeks, seq: o.seq}; ops.push(r); bySite[o.site] = r; }
  const stock = new Map(); for (const sid in G.stock || {}) if (bySite[sid]) stock.set(bySite[sid], G.stock[sid]);
  const lie = F()?.lielow || {};
  return {gang: G.gang || 'cartel', week: G.week, ops, bySite, conns: G.conns, held: H, border: new Set([...H].filter(i => [...adj(i)].some(j => oc.has(j)))), rivalNbs: oc,
    disabled: new Set(), lowNb: new Set(Object.keys(lie).map(Number)), stock, connAt: G.connAt || {}, routeAge: G.routeAge || {}, fullLine: G.fullLine || [], priceWar: !!F()?.priceWar};
}
function calc() {
  const B = board(), r = Rules.night(B), heats = Rules.heatGain(B, r.stock), parts = {}, det = {}, share = {};
  for (const o of B.ops) { const w = r.worth.get(o) || 0, h = (Rules.stat(B, o, 'heat') + RT.lvlHeat * Math.max(0, o.lvl - 3)) / RT.heatGainDiv;
    parts[o.site] = [w, 0]; det[o.site] = {take: w, mult: 0, heat: h, trig: 1, covered: r.covered.has(o)};
    share[o.site] = (r.cashOf.get(o) || 0) * (1 + r.bonus) + (r.loneOf.get(o) || 0); }   // each dollar counted once: at the seller, or the lone operation
  let racket = 0; if (F()?.racket) { const fr = new Set(Object.values(G.ops).filter(o => CARDS[o.card].op === 'front').map(o => o.nb)), empty = new Set();
    for (const i of fr) for (const j of adj(i)) if (!G.nb[j].owner) empty.add(j); racket = 15 * empty.size; }
  const loot = F()?.loot || 0, total = r.cash + racket + loot, sold$ = r.sold * RT.unit + r.lone, product = Math.max(1, r.product), cut = sold$ / product, street = sold$ ? (total - loot) / sold$ : 0;   // loot is added after Street Value
  const links = r.links.map(l => [l.a.site, l.b.site, l.kind, l.mult, l.skim, l.units, l.cash || 0]), dry = (r.dry || []).map(l => [l.a.site, l.b.site]), slots = {}; for (const [o, m] of r.slotMax) { const f = r.slotLeft.get(o); slots[o.site] = [m[0], m[0] - f[0], m[1], m[1] - f[1]]; }   // [in max, in used, out max, out used]
  return {total, cash: total, dry, product: r.product, cut, street, routes: r.routes, est: r.est, bonus: r.bonus, loot, lines: r.lines, full: r.full, stock: r.stock, seen: r.seen, coverBy: r.coverBy, B,
    share, T: total, M: 1, X: 1, heats, heat: Object.values(heats).reduce((a, b) => a + b, 0), parts, det, gives: {}, links, opsM: 0, connM: 0, racket, slots};
}

/* ---------------- the rival: the other gang ---------------- */
const RIVALS = {
  cartel: {The: 'The Cartel', the: 'the Cartel', short: 'Cartel', blurb: 'Money and reach. They spread fast, but their spots are thin.', kinds: ['store', 'corner', 'industrial'], opStr: .75, place: 2, push: .8, hit: .7, expand: 1.6, lvlUp: .1, start: [3, 1], warCurve: [-12, 9.5], order: ['Expand', 'Push', 'Hit']}   /* wide: many weak spots, its crews pile up late */,
  family: {The: 'The Family', the: 'the Family', short: 'Family', blurb: 'Old money and loyalty. Few spots, all fortified, and they hit back.', kinds: ['store', 'bar', 'house'], opStr: 1.35, place: .5, push: 1.1, hit: 1.2, expand: .6, lvlUp: .6, start: [1, 2], warCurve: [-14, 10], order: ['Hit', 'Push', 'Expand']}   /* fortified: few strong spots, a strong war crew from the start */,
  set: {The: 'The Set', the: 'the Set', short: 'Set', blurb: 'Loud and hungry. They push early and hit often.', kinds: ['corner', 'house', 'car'], opStr: 1, place: 1.2, push: 1.3, hit: 1.1, expand: 1, lvlUp: .3, start: [2, 1], warCurve: [-16, 10.5], order: ['Push', 'Hit', 'Expand']}   /* loud: pushes first, crews that start weak and grow fast */};
const RKIND = {bar: ['Back Room', 'note'], corner: ['Corner', 'corner'], car: ['Garage', 'car'], store: ['Front', 'shop'], industrial: ['Depot', 'box'], house: ['Clubhouse', 'house']};
const RV = () => RIVALS[G?.rival] || RIVALS.family;
const pip = h => Math.max(0, Math.floor(h + .49));   // an operation's heat in whole pips (a half rounds down)
const QUALITY = {level: 'auto', low: false};   // Auto / High / Low; drawing code reads QUALITY.low
function setQuality(level) {
  QUALITY.level = level; try { localStorage.setItem('dt_quality', level); } catch (e) {}
  const phone = matchMedia('(pointer: coarse)').matches || devicePixelRatio > 2;
  QUALITY.low = level === 'low';
  const maxDPR = level === 'high' ? 2 : level === 'low' ? 1.5 : phone ? 1.5 : 2;   // resolution was the phone's bottleneck
  window.CityMap?.setQuality?.({maxDPR, tileLOD: level === 'low' ? 'low' : {start: 150, full: 220}, liveLabels: level !== 'low'});   // Low: text baked into the moving picture again (cheaper, but it stretches)
}
const BDF = '"Silkscreen",system-ui,sans-serif';   // canvas text uses the same pixel font as the page
const CVS = () => (UI.scale || 1) * (matchMedia('(pointer: fine)').matches ? 1.25 : 1);   // map labels follow the Text setting; desktop reads them from further away
const setHTML = (el, h) => { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } };   // skip identical rebuilds (they restart animations)
const hv = v => String(Math.round(v));   // heat is shown in whole pips
const DN = () => D?.district || 'the district';   // the district's name, from its data file
const rvn = t => String(t).replace(/The Old Crew/g, RV().The).replace(/the Old Crew/g, RV().the).replace(/Old Crew/g, RV().short);
const rName = r => `${RV().short} ${RKIND[r.kind]?.[0] || 'spot'}`;
const ropsIn = i => Object.values(G.rops || {}).filter(r => r.nb === i);
const rStr = r => r.lvl * RV().opStr;
const ropSum = i => ropsIn(i).reduce((a, r) => a + rStr(r), 0);
function rPlace(i, lvl = 1) {
  if (ropsIn(i).length >= RULES.opsPerNb) return null;
  const R = RV(), free = s => !G.ops[s.id] && !G.rops[s.id];
  let pool = BYNB[i].filter(s => free(s) && R.kinds.includes(s.kind)); if (!pool.length) pool = BYNB[i].filter(s => free(s) && s.kind !== 'house'); if (!pool.length) pool = BYNB[i].filter(free);
  if (!pool.length) return null;
  pool.sort((a, b) => (b.main - a.main) * 2 + (b.stores200 - a.stores200) / 20);
  const st = pool[0]; G.rops[st.id] = {site: st.id, nb: i, kind: st.kind, lvl}; return st.id;
}
function rLevelUp() { const all = Object.values(G.rops).filter(r => r.lvl < 3); if (!all.length) return; const H = held(), front = all.filter(r => H.some(h => adj(h).has(r.nb))); (front.length ? front : all).sort((a, b) => a.lvl - b.lvl || a.site - b.site)[0].lvl++; }   // the weakest spot facing you first
function killRop(sid, msg) { const r = G.rops[sid]; if (!r) return; delete G.rops[sid]; G.stats.rkill = (G.stats.rkill || 0) + 1; if (msg) G.events.push(msg); }
function rivalWeek() {   // their spots make heat, hot rival turf gets raided, then they grow
  const R = RV(), oc = IDS.filter(i => G.nb[i].owner === 'oc'); if (!oc.length) return;
  const dirty = hasConn('Dirty Cops'), at = dirty ? RULES.rRaidAt - 2 : RULES.rRaidAt;
  for (const i of oc) { const h = G.nb[i].heat, rs = ropsIn(i).sort((a, b) => b.lvl - a.lvl);
    if (h >= at && rs.length && rnd() < Math.min(.9, (h - at + 1) * .18 * (dirty ? 2 : 1))) { const r = rs[0]; if (!QUIET && !UI.instant) (G.pendingRaids = G.pendingRaids || []).push(r.site);
      r.lvl--; G.nb[i].heat = Math.max(0, h - 4); if (r.lvl <= 0) killRop(r.site, `<b class="ok">The police raid the ${rName(r)} in ${NBD[i].name}.</b> It’s shut down.`); else G.events.push(`The police raid the ${rName(r)} in ${NBD[i].name}. It drops a level.`); } }
  if (G.week < 2) return;
  let n = R.place >= 1 ? R.place : (G.week % 2 ? 0 : 1); const H = held(), front = i => H.some(h => adj(h).has(i)) ? 1 : 0;
  for (; n > 0; n--) { const cand = oc.filter(i => ropsIn(i).length < RULES.opsPerNb).sort((a, b) => front(b) - front(a) || ropsIn(a).length - ropsIn(b).length); if (cand.length) rPlace(cand[0]); else rLevelUp(); }
  G.lvlAcc = (G.lvlAcc || 0) + R.lvlUp; while (G.lvlAcc >= 1) { G.lvlAcc -= 1; rLevelUp(); }   // levels at the gang's own steady rate
}
const ramp = () => Math.pow(1 + RT.rival.ramp, G.week - 1);   // the rival grows a little stronger every week
const ocBase = () => Math.max(.5, (RULES.rBase + RULES.rWeek * G.week + (G.ocForm || 0)) * ramp());
function ocDefParts(i) { let near = 0; for (const j of adj(i)) if (G.nb[j].owner === 'oc') near += ropSum(j) * RULES.rNear; return {base: ocBase(), here: ropSum(i) * RULES.rHere, near}; }
function ocAtkParts(i) { let from = 0; for (const j of adj(i)) if (G.nb[j].owner === 'oc') from += ropSum(j) * RULES.rAtk * RV().push; return {base: ocBase(), from}; }
const ocDef = i => { const p = ocDefParts(i); return p.base + p.here + p.near; };
const ocAtk = i => { const p = ocAtkParts(i); return p.base + p.from; };
const ocDefText = i => { const p = ocDefParts(i); return `base ${p.base.toFixed(1)} · spots here +${p.here.toFixed(1)} · next door +${p.near.toFixed(1)}`; };
const isCrew = o => CARDS[o.card].op === 'crew';
const ropDef = r => 1 + 2 * r.lvl * RV().opStr;   // a rival spot's 🛡: the Family's fortified spots hold far better than the Cartel's
function hitAtk(sid) { const r = G.rops[sid]; if (!r) return 0; let a = RT.hitAtk + GANG().moveAtkAdd; for (const h of held()) if (adj(h).has(r.nb) || h === r.nb) a += .5 * sumStat(opsIn(h), 'atk'); return a; }   // the Hit's own ⚔ plus half your operations' ⚔ next door
const hitMargin = sid => G.rops[sid] ? hitAtk(sid) - ropDef(G.rops[sid]) : -99;
const hitChance = sid => hitMargin(sid) > 0 ? 1 : 0;
const hasConn = f => !!G?.conns.some(n => FXN(n) === f);
const connSlots = () => RULES.connSlots + (G?.bonusSlot || 0) + (hasConn('Consigliere') ? 1 : 0);
function addConn(n) { if (G.conns.includes(n)) return false; G.conns.push(n); (G.connAt = G.connAt || {})[n] = G.week; return true; }   // the week it came in: growing connections count from here
function addSpoils(n, why) { const pool = shuffle(rivalCards()); if (pool.length) (G.spoils = G.spoils || []).push({why, cards: pool.slice(0, n)}); }   // the rival's cards, picked at the shop
const ocStrength = () => ocBase();
function control() { const n = IDS.length, me = IDS.filter(i => G.nb[i].owner === 'me').length, oc = IDS.filter(i => G.nb[i].owner === 'oc').length; return {me: me / n, oc: oc / n, free: (n - me - oc) / n, nMe: me, nOc: oc, n}; }
const nearRival = o => IDS.some(j => G.nb[j].owner === 'oc' && (j === o.nb || adj(j).has(o.nb) || [...adj(j)].some(k => adj(k).has(o.nb))));   // within two neighbourhoods
function hitTarget() {   // the Family's high profile: Hits go for the highest-level operation; otherwise the fullest Stash
  const near = Object.values(G.ops).filter(o => !isCrew(o) && nearRival(o)), st = s => (G.stock || {})[s] || 0;
  if (GANG().hitBest) return near.sort((a, b) => b.lvl - a.lvl || st(b.site) - st(a.site))[0];
  return near.filter(o => CARDS[o.card].op === 'stash').sort((a, b) => st(b.site) - st(a.site) || b.lvl - a.lvl)[0];
}
function makeIntents() {
  G.intents = [];
  if (G.week <= RULES.grace) return;
  const H = held(), ops = Object.values(G.ops), rp = p => Math.min(.95, p * ramp());
  const border = H.filter(i => [...adj(i)].some(j => G.nb[j].owner === 'oc'));
  const ocFree = IDS.filter(j => !G.nb[j].owner && [...adj(j)].some(k => G.nb[k].owner === 'oc'));
  if (G.retaliate != null && G.ops[G.retaliate]) G.intents.push({who: 'OC', kind: 'Hit', site: G.retaliate, nb: G.ops[G.retaliate].nb, payback: 1});
  G.retaliate = null;
  // move 1 is always the rival's, move 2 always the police's
  if (!G.intents.length && G.ocBroken) G.intents.push(null);
  if (!G.intents.length) {
    // no dice: each move builds up at the rival's own rate (its curve, growing with the weeks); the first one ready, in the gang's order, is played
    const RR = RV(), t = hitTarget(), weakest = border.length ? border.reduce((a, b) => holdMargin(b) < holdMargin(a) ? b : a) : null;
    const ready = {Hit: t, Push: weakest, Expand: ocFree.length ? ocFree.sort((a, b) => [...adj(b)].filter(k => G.nb[k].owner === 'oc').length - [...adj(a)].filter(k => G.nb[k].owner === 'oc').length || a - b)[0] : null};
    const acc = G.ai = G.ai || {Hit: 0, Push: 0, Expand: 0}, rate = {Hit: RT.rival.hitP * RR.hit, Push: RT.rival.pushP * RR.push, Expand: RT.rival.expandP * RR.expand};
    for (const k in acc) acc[k] = Math.min(2, acc[k] + Math.min(.95, rate[k] * ramp()));
    const k = RR.order.find(m => acc[m] >= 1 && ready[m] != null);
    if (k) { acc[k] -= 1; G.intents.push(k === 'Hit' ? {who: 'OC', kind: 'Hit', site: t.site, nb: t.nb} : {who: 'OC', kind: k, nb: ready[k]}); }
    else G.intents.push(null);
  }
  // the police serve a Warrant on the hottest neighbourhood: chance 15% at heat 3, 30% at 4, 45% at 5
  const hot = H.filter(i => opsIn(i).some(o => !Rules.C[o.card].mod?.noWarrant)).sort((a, b) => G.nb[b].heat - G.nb[a].heat)[0], hh = hot != null ? G.nb[hot].heat : 0;
  if (hot != null && hh >= RULES.warrantHeat && rnd() < RULES.warrantP * (hh - RULES.warrantHeat + 1)) {
    const t = opsIn(hot).filter(o => !Rules.C[o.card].mod?.noWarrant).sort((a, b) => b.lvl - a.lvl)[0]; G.intents.push({who: 'TF', kind: 'Warrant', site: t.site, nb: hot}); }
  else G.intents.push(null);
  G.intents = G.intents.map(x => x || {who: '-', kind: 'Quiet', done: 0});
}
function intentShort(it) {
  const nm = i => NBD[i]?.name, o = it.site != null ? G.ops[it.site] : null;
  if (it.kind === 'Push') return `Push · ${nm(it.nb)} · ${holdMargin(it.nb) >= 0 ? `you hold ${holdMargin(it.nb) > 0 ? byText(holdMargin(it.nb)) : 'on a tie'}` : `you lose ${byText(holdMargin(it.nb))}`}`;
  if (it.kind === 'Hit') return `${it.payback ? 'Payback hit' : 'Hit'} · ${o ? nameOf(o.card) : 'operation'}, ${nm(it.nb)}`;
  if (it.kind === 'Warrant') return `Warrant · ${o ? nameOf(o.card) : 'operation'}, ${nm(it.nb)}${G.nb[it.nb]?.heat < RULES.warrantHeat ? ' (heat too low)' : ''}`;
  if (it.kind === 'Expand') return `Moving into ${nm(it.nb)}`;
  return 'Quiet';
}
function intentText(it) {
  const nm = i => NBD[i]?.name, op = it.site != null && G.ops[it.site] ? `${nameOf(G.ops[it.site].card)} in ${nm(it.nb)}` : nm(it.nb);
  return {Push: `Push into ${nm(it.nb)}`, Hit: `Hit your ${op}`, Expand: `Move into ${nm(it.nb)}`, Warrant: `Warrant on your ${op} (if heat there is 3+)`}[it.kind] || 'Nothing';
}
const sumStat = (os, k) => { const B = board(); return os.reduce((a, o) => a + Rules.stat(B, B.bySite[o.site], k), 0); };
function defenceParts(i) {   // 🛡: half of your operations' defence here, a quarter of next door's
  const p = {base: 3, here: .5 * sumStat(opsIn(i), 'def'), near: 0, muscle: 0, stand: F().stand?.[i] ? 4 : 0};
  for (const j of adj(i)) if (G.nb[j].owner === 'me') p.near += .25 * sumStat(opsIn(j), 'def');
  p.extra = F().standFirm?.[i] ? 3 : 0;
  return p;
}
function defence(i) { const p = defenceParts(i); return p.base + p.here + p.near + p.muscle + p.stand + p.extra; }
function defenceText(i) { const p = defenceParts(i); return `base 3 · operations here +${p.here.toFixed(1)} · next door +${p.near.toFixed(1)}${p.stand ? ' · standing firm +4' : ''}${p.extra ? ' · Stand Firm +3' : ''}`; }
const phi = z => 1 / (1 + Math.exp(-1.702 * z));   // normal CDF approximation
function attackParts(i) {   // ⚔: half of your operations' attack next door
  const p = {base: 2, near: 0, muscle: 0, extra: 0};
  for (const j of adj(i)) if (G.nb[j].owner === 'me') p.near += .5 * sumStat(opsIn(j), 'atk');
  return p;
}
function attack(i) { const p = attackParts(i); return p.base + p.near + p.muscle + p.extra; }
const holdMargin = i => defence(i) - ocAtk(i), pushMargin = i => pushAtk(i) - ocDef(i), pushAtk = i => attack(i) + RT.moveAtk + GANG().moveAtkAdd + (hasConn('Fresh Faces') ? Object.values(G.ops).filter(o => CARDS[o.card].op === 'crew').length : 0);   // the Set rides harder; Fresh Faces: +1 per Crew   // your Push brings its own ⚔; you hold on a tie, a Push must beat their 🛡
const holdChance = i => holdMargin(i) >= 0 ? 1 : 0, pushChance = i => pushMargin(i) > 0 ? 1 : 0;
const byText = m => m > 0 ? `by ${num(m)}` : m < 0 ? `short by ${num(-m)}` : 'tied';
function levelDown(o) { o.lvl--; if (o.lvl <= 0) { delete G.ops[o.site]; if (G.stock) delete G.stock[o.site]; } }
function strobe(kind = 'police') { if (UI.instant) return; document.body.classList.remove('shake'); void document.body.offsetWidth; document.body.classList.add('shake'); setTimeout(() => document.body.classList.remove('shake'), 450); const el = $('gStrobe'); el.className = 'g ' + kind; void el.offsetWidth; el.classList.add('on'); }
function raid(o, why) {
  (UI.raidKind = UI.raidKind || {})[o.site] = /^Warrant/.test(why) ? 'warrant' : 'raid';   // for the thunder: warrants roll at mid distance, raids strike close
  strobe(); if (!QUIET && !UI.instant) { if (G.phase === 'play' && !G.scoringWeek) raidFx(o.site); else (G.pendingRaids = G.pendingRaids || []).push(o.site); }
  G.stats.raids++; const i = o.nb, was = nameOf(o.card); if (G.stock) delete G.stock[o.site]; levelDown(o);
  G.events.push(`<b class="bad">${why}:</b> your ${was} in ${NBD[i].name} ${G.ops[o.site] ? 'drops a level' : 'is shut down'}.`);
}
const revengeText = () => { const w = revengeWeek(); return w == null ? '' : ` But they’re planning their revenge in <b>week ${w}</b>${w === G.week ? ': tonight' : ''}.`; };
function checkOcBroken() {
  if (G.ocBroken || IDS.some(i => G.nb[i].owner === 'oc')) return;
  G.ocBroken = 1; G.events.push(`<b class="ok">You have cleared ${DN()} of ${RV().the}.</b>${revengeText()}`);
  const pool = Object.values(CARDS).filter(c => c.cls === 'conn' && !G.conns.includes(c.name) && c.gang === G.rival);
  G.ocLoot = []; while (G.ocLoot.length < 3 && pool.length) G.ocLoot.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0].name);
}
function showOcLoot(after) {
  SFX.jingle(); strobe('win');
  modal(`<div class="stamp ok">Cleared</div><h2>You have cleared ${DN()} of ${RV().the}</h2>${revengeWeek() == null ? '' : `<p>${revengeText().trim()}</p>`}<p>Take their best connection. It’s free, and it gets its own slot.</p>
    <div class="shopGrid">${G.ocLoot.map((n, j) => `<div class="card">${cardHTML(n, `<span class="price"><button data-loot="${j}">Take it</button></span>`)}</div>`).join('')}</div>`);
  fitShop(); $('gMbox').querySelectorAll('[data-loot]').forEach(b => b.onclick = () => { const n = G.ocLoot[+b.dataset.loot]; addConn(n); G.bonusSlot = (G.bonusSlot || 0) + 1; G.ocLoot = null; tip(`${n} is yours.`); closeModal(); after(); render(); });
}
function winClash(i) {
  const rv = [...adj(i)].filter(j => G.nb[j].owner === 'oc');
  if (rv.length && holdMargin(i) >= RULES.warEdge) { G.nb[rv[0]].owner = null; ropsIn(rv[0]).forEach(r => killRop(r.site)); addSpoils(2, 'Held and struck back'); G.stats.clash++; G.events.push(`<b class="ok">You hold ${NBD[i].name}</b> and push ${RV().the} out of ${NBD[rv[0]].name}. You pick from their cards at the shop.`); }
  else G.events.push(`<b class="ok">You hold ${NBD[i].name}.</b>`);
}
function resolveHit(o) {   // the rival's Hit: their ⚔ against the target's 🛡 and the Crew escorting it
  if (hasConn('Omerta') && (G.omerta = (G.omerta || 0) + 1) % 2) { G.events.push(`Omertà: nobody talks, and the hit on your ${nameOf(o.card)} goes nowhere.`); return; }
  const B = board(), r = Rules.night(B), t = B.bySite[o.site], crew = r.coverBy.get(t), crewDef = crew ? Rules.stat(B, crew, 'def') : 0;
  const atk = (RT.rival.atk0 + RT.rival.atkWk * G.week + Rules.GANGS[G.rival].atkAdd) * ramp(), def = Rules.stat(B, t, 'def') + crewDef + (F().standFirm?.[o.nb] ? 3 : 0);
  if (crew && crewDef >= atk) { G.events.push(`Your ${nameOf(crew.card)} turns back a hit on your ${nameOf(o.card)} in ${NBD[o.nb].name}.`); return; }
  G.stats.hits++;
  if (atk > def) { const was = nameOf(o.card); if (G.stock) delete G.stock[o.site]; levelDown(o); G.events.push(`<b class="bad">${RV().The} hit your ${was}</b> in ${NBD[o.nb].name}: ${G.ops[o.site] ? 'down a level' : 'shut down'}, stock gone.`); }
  else { if (G.stock?.[o.site]) G.stock[o.site] /= 2; G.events.push(`<b class="bad">${RV().The} hit your ${o.card}</b> in ${NBD[o.nb].name}. It holds, but half its stock is gone.`.replace(o.card, nameOf(o.card))); }
}
function resolveIntents(list = G.intents) {
  for (const it of list) {
    it.done = 1; if (it.kind === 'Quiet') continue;
    if (it.cancelled) { G.events.push(`${it.who === 'OC' ? RV().The : 'The police'}: ${it.kind} called off.`); continue; }
    const k = it.kind;
    if (k === 'Warrant') {
      const o = G.ops[it.site]; if (!o) continue;
      if (G.nb[o.nb].heat < RULES.warrantHeat) { G.events.push(`The warrant on ${NBD[o.nb].name} goes nowhere: not enough heat.`); continue; }
      if (hasConn('Bail Money') && (G.bail = (G.bail || 0) + 1) % 2) { G.events.push(`Bail Money: the warrant on ${NBD[o.nb].name} doesn’t stick.`); continue; }
      raid(o, 'Warrant served');
    } else if (k === 'Push') {
      const i = it.nb; if (G.nb[i].owner !== 'me') continue;
      if (holdMargin(i) < 0) {
        if (opsIn(i).length) G.ocForm = (G.ocForm || 0) + 1;   // walking into empty turf doesn't make them stronger
        const w = opsIn(i).sort((a, b) => a.lvl - b.lvl)[0]; if (w) levelDown(w); G.nb[i].heat = Math.min(RULES.heatMax, G.nb[i].heat + 1);
        if (!opsIn(i).length) { G.nb[i].owner = 'oc'; G.stats.nbLost++; rPlace(i); G.events.push(`<b class="bad">${RV().The} take ${NBD[i].name}.</b> Nothing of yours was left standing there.`); }
        else G.events.push(`<b class="bad">${RV().The} beat you in ${NBD[i].name}.</b> Your weakest operation there drops a level.`);
      } else { G.ocForm = (G.ocForm || 0) - 1; winClash(i); }
    } else if (k === 'Hit') { const o = G.ops[it.site]; if (o) resolveHit(o); }
    else if (k === 'Expand') { if (!G.nb[it.nb].owner) { G.nb[it.nb].owner = 'oc'; rPlace(it.nb); G.events.push(`${RV().The} move into ${NBD[it.nb].name}.`); } }
  }
}

let endArmed = 0;
/* ---------------- deck ---------------- */
const CLS_ORDER = {op: 0, upg: 2, move: 3, conn: 4};
function handAdd(...names) {   // put each new card at the end of its class group, leaving the rest of the hand as it is
  for (const x of names) { if (!x) continue; const r = CLS_ORDER[CARDS[x].cls] ?? 9; let at = G.hand.length; for (let k = G.hand.length - 1; k >= -1; k--) { if (k < 0 || (CLS_ORDER[CARDS[G.hand[k]].cls] ?? 9) <= r) { at = k + 1; break; } } G.hand.splice(at, 0, x); } }
const byClass = h => h.map((x, k) => [x, k]).sort((a, b) => (CLS_ORDER[CARDS[a[0]].cls] ?? 9) - (CLS_ORDER[CARDS[b[0]].cls] ?? 9) || a[1] - b[1]).map(a => a[0]);
function drawCards(k) {
  const out = [];
  for (let n = 0; n < k; n++) { if (!G.draw.length) { G.draw = shuffle(G.disc); G.disc = []; if (!G.draw.length) break; } out.push(G.draw.pop()); }
  return out;
}
function addCard(x, toDraw = false) { G.deck.push(x); if (toDraw === 'hand' && G.hand.length < RULES.handMax) handAdd(x); else if (toDraw) G.draw.splice(Math.floor(rnd() * (G.draw.length + 1)), 0, x); else G.disc.push(x); }

/* ---------------- game flow ---------------- */
const qGang = () => { const q = typeof location !== 'undefined' && /[?&]gang=(\w+)/.exec(location.search || ''); return q && Rules.GANGS[q[1]] ? q[1] : null; };
function newGame(seed, gang = qGang()) {
  RS = seed; G = {seed, week: 1, gang: null, rival: null, nb: {}, ops: {}, deck: [], draw: [], disc: [], hand: [], plays: 0, conns: [], cnt: {}, cash: RULES.stacksStart, inv: 0,
    intents: [], flags: null, stats: {raids: 0, hits: 0, clash: 0, nbLost: 0, costs: 0, rerolls: 0, best: 0}, takes: [], log: [], events: [],
    phase: 'setup', nextQ: null, carry: 0, shop: [], rerollN: 0, stock: {}, routeAge: {}, fullLine: [], lineCount: 0};
  IDS.forEach(i => G.nb[i] = {owner: null, heat: 0});
  if (gang) setGang(gang);
}
function setGang(gang) {   // your gang's deck; the rival is the other gang
  G.gang = gang; const others = Object.keys(Rules.GANGS).filter(g => g !== gang && RIVALS[g]); G.rival = others[Math.floor(rnd() * others.length)];   // the rival: one of the other gangs, by the run's seed
  try { document.documentElement.style.setProperty('--me', GANG_HEX[gang]); document.documentElement.style.setProperty('--them', GANG_HEX[G.rival]); } catch (_) {}
  G.deck = Rules.GANGS[gang].deck.slice(); G.draw = shuffle([...G.deck]);
}
function resetFlags() { G.flags = {lielow: {}, stand: {}, standFirm: {}, priceWar: 0, racket: 0, loot: 0, pushWon: 0}; }
const addLoot = share => { const v = Math.round(share * quota()); F().loot = (F().loot || 0) + v; return v; };   // loot from moves and wars: cash on top of this week's sales
function hops(a) { const d = {[a]: 0}, q = [a]; while (q.length) { const x = q.shift(); for (const y of adj(x)) if (!(y in d)) { d[y] = d[x] + 1; q.push(y); } } return d; }
function startGroup(i) { const d = hops(i), sc = j => NBD[j].homes / 1000 + NBD[j].stores / 30; return [...IDS].filter(j => j !== RT.district.hot).sort((a, b) => (d[a] ?? 99) - (d[b] ?? 99) || sc(b) - sc(a)).slice(0, RULES.startNbs); }
function setupStart(i) {
  if (!G.gang) setGang('cartel');
  const d = hops(i), mine = startGroup(i);
  mine.forEach(j => G.nb[j].owner = 'me');
  [...IDS].filter(j => !G.nb[j].owner && j !== RT.district.hot).sort((a, b) => (d[b] ?? 99) - (d[a] ?? 99)).slice(0, RULES.ocStart).forEach(j => G.nb[j].owner = 'oc');   // nobody starts on the district's hotspot
  G.rops = {}; IDS.filter(j => G.nb[j].owner === 'oc').forEach(j => { const [n, l] = RV().start; for (let k = 0; k < n; k++) rPlace(j, l); });
  log(`You set up in ${NBD[i].name} for ${GANG().name}.`);
  startWeek();
}
function openLine(hand) {   // week 1's hand. RT.openOps: that many operations (any kind, off the shuffled deck), a Push or Hit, the rest moves and upgrades; RT.openLine: a full line
  if (RT.openOps) {
    G.draw.push(...hand); const take = f => { const j = G.draw.findIndex(f); return j < 0 ? null : G.draw.splice(j, 1)[0]; };
    const out = []; for (let n = 0, x; n < RT.openOps && (x = take(x => CARDS[x].cls === 'op')); n++) out.push(x);
    { const m = take(x => x === 'Push' || x === 'Hit'); if (m) out.push(m); }
    for (let x; out.length < RULES.hand && (x = take(x => CARDS[x].cls !== 'op')); ) out.push(x);
    return out;
  }
  const want = ['lab', 'stash', 'seller'], is = (x, w) => w === 'seller' ? ['corner', 'front'].includes(CARDS[x].op) : CARDS[x].op === w;
  for (const w of want) { if (hand.some(x => is(x, w))) continue; const j = G.draw.findIndex(x => is(x, w)); if (j < 0) continue;
    const k = hand.findIndex(x => !want.some(v => is(x, v))); if (k < 0) continue; const x = G.draw.splice(j, 1)[0]; G.draw.unshift(hand[k]); hand[k] = x; }
  return hand;
}
function startWeek() {
  G.warsDone = 0; G.bossDone = 0;
  resetFlags(); makeIntents();
  const kept = G.hand || [];   // unplayed cards and cards bought last week
  let hand = kept.concat(drawCards(Math.max(0, Math.min(kept.length ? RULES.draw : RULES.hand, RULES.handMax - kept.length))));
  if (G.week === 1 && !kept.length && (RT.openLine || RT.openOps)) hand = openLine(hand);
  if (kept.length) { G.hand = kept.slice(); handAdd(...hand.slice(kept.length)); hand = G.hand; } else hand = byClass(hand);
  G.hand = hand; G.swaps = 2; G.round = 0; G.played = 0; G.extraBought = 0; G.night = false; G.events = []; G.hits0 = G.stats.raids + G.stats.hits; G.badBatch = false; G.phase = 'play';
  UI.sel = null; UI.pending = null; UI.hold = null; UI.focus = null; render(); { let seen = '1'; try { seen = localStorage.getItem('dt_held'); } catch (_) {} if (!seen && G.week <= 2) setTimeout(() => anchored(atCard(0), () => tip('Tip: hold a card to read all of it.')), 2600); } titleCard(`Week ${G.week}`, G.week === 1 ? `${GANG().name} vs ${RV().The}` : bossWeek() ? `War with ${rivalBoss()}` : G.week === WINTER_WEEK && window.WinterArt ? 'First snow' : '');
  const boss = GANG().boss;
  if (G.week === 1) setTimeout(() => { if (G?.week === 1 && G.phase === 'play' && !G.night) phone(boss, `${RV().The} run the far side of ${DN()}. ${RV().blurb}`); }, 8300);
  if (bossWeek()) setTimeout(() => { if (G?.phase === 'play' && !G.night && bossWeek() && !warSplash('start')) phone(boss, `${rivalBoss()} wants a war tonight. Make the count too: ${fmt(quota())}.`); }, 1700); else setTimeout(() => { if (!G) return; const w = rivalGone() && G.week > 1 ? revengeWeek() : null; phone(boss, w ? `Quiet without ${RV().the}. They’ll want revenge in week ${w}. Get ${fmt(quota())} and get ready.` : BOSS_TXT(G.week)); }, 1500);
}
function titleCard(big, small) {
  if (UI.instant) return; const el = $('gTitle'); el.innerHTML = `<b>${big}</b><i></i><span>${small}</span>`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); SFX.whoosh();
}
function resolveRound() {   // rules: the next opponent move lands; after the last one the week is scored (instantly when UI.instant)
  if (!G || G.phase !== 'play') return;
  G.night = true;
  const it = G.intents[G.round], n0 = G.events.length;
  if (it) resolveIntents([it]);
  anchored(it && it.nb != null && !UI.instant ? atNb(it.nb) : null, () => G.events.slice(n0).forEach(e => toast(e)));
  checkOcBroken(); G.round++; UI.undo = null; UI.sel = null; UI.pending = null; UI.pick = null;
  if (UI.instant) { if (G.round < RULES.plays) return resolveRound(); if (!G.warsDone) { G.warsDone = 1; for (const [i, j, by] of borderWars()) resolveWar(i, j, by); } if (bossWeek() && !G.bossDone) { G.bossDone = 1; resolveBossWar(); } endWeek(); render(); }
}
let roundTimer = 0;
function endWeek() { G.scoringWeek = 1; try { return endWeek0(); } finally { if (G) G.scoringWeek = 0; } }
function endWeek0() {
  const b = calc(), B = b.B;
  // the night: stock carries over, links age, full lines are remembered
  G.stock = {}; for (const [o, n] of b.stock) G.stock[o.site] = n;
  { const a = {}; for (const k of b.seen) a[k] = (G.routeAge?.[k] || 0) + 1; G.routeAge = a; }   // links that ran this week age by one; broken links reset
  G.fullLine = [...b.full]; G.lineCount = b.lines;
  // heat: this week's lands, the police act on it, then it cools
  const h = {}; for (const i of IDS) h[i] = Math.min(RULES.heatMax, Math.max(0, Math.round(G.nb[i].heat + (b.heats[i] || 0) + (G.nb[i].owner === 'oc' ? RULES.rHeat * ropsIn(i).reduce((a, r) => a + r.lvl, 0) : 0))));
  for (const i of held()) { const here = opsIn(i); if (!here.length || h[i] < raidAt() || rnd() >= raidP()) continue;   // raids at heat 5: half the time, the two highest operations drop a level
    here.sort((a, c) => c.lvl - a.lvl).slice(0, 2).forEach(o => raid(o, `Raid (heat ${h[i]})`)); here.forEach(o => { if (G.stock) delete G.stock[o.site]; }); h[i] = Math.max(0, h[i] - 3); }
  for (const i of IDS) G.nb[i].heat = Math.max(0, h[i] - coolOf(i));
  rivalWeek();
  G.stats.peakHeat = Math.max(G.stats.peakHeat || 0, ...Object.values(h));
  // the rival taking over the district: one week's warning, then it's over
  const oc = control().oc;
  if (oc >= RULES.ocLoseAt) { if (G.ocWarn) return gameOver(false, `${RV().The} run ${Math.round(oc * 100)}% of ${DN()}. You’re squeezed out.`, b); G.ocWarn = 1; G.events.push(`<b class="bad">${RV().The} hold ${Math.round(oc * 100)}% of ${DN()}.</b> Push them back under ${Math.round(RULES.ocLoseAt * 100)}% by next week or you’re finished.`); }
  else G.ocWarn = 0;
  const q = quota(), take = b.total; G.takes.push(take); G.stats.best = Math.max(G.stats.best, take);
  if (take < q) return gameOver(false, `${GANG().boss} wanted ${usd(q)} and you had ${usd(take)}.`, b);
  const surplus = Math.max(0, take - q), pay = RULES.stackBase, over = Math.min(RULES.overCap, Math.floor(surplus / (RULES.overStep * q) + 1e-9)), intr = Math.min(RULES.intCap, Math.floor(G.cash / RULES.intPer));
  G.cash += pay + over + intr; G.lastPay = pay; G.lastOver = over; G.lastInt = intr;
  if (G.week === RULES.weeks) return gameOver(true, '', b);
  G.nextQ = null;
  for (const o of Object.values(G.ops)) o.weeks++;
  G.phase = 'results'; G.lastCalc = b; G.lastQ = q; G.lastTake = take; G.lastSurplus = surplus;
  UI.showResults();
}
function gameOver(win, why, b) {
  if (UI.nightOn) nightOn(false);
  G.phase = 'over'; G.won = win; G.why = why; G.lastCalc = b; render(); UI.showOver(win, why);
}

/* ---------------- shop: two connections, your gang's line, then anything ---------------- */
const priceOf = n => Math.max(1, CARDS[n].price - (CARDS[n].cls === 'op' && CARDS[n].gang === G.gang ? GANG().opDiscount : 0) + (CARDS[n].gang !== G.gang ? 1 : 0));   // the rival's cards cost a stack more
const rerollCost = () => RULES.rerolls[Math.min(G.rerollN, RULES.rerolls.length - 1)];
const removeCost = () => 6;
const payoffCost = () => 4 + 2 * (G.payoffN || 0);
const hotNb = () => { const H = held(); return H.length ? H.reduce((a, i) => G.nb[i].heat > G.nb[a].heat ? i : a) : null; };
function rollShop() {
  const pool = Object.values(CARDS).filter(c => c.gang === G.gang && !(c.cls === 'conn' && G.conns.includes(c.name))), take = (f, n) => shuffle(pool.filter(f)).slice(0, n);   // your gang's own cards
  const gg = GANG(), conns = take(c => c.cls === 'conn', 2), ops = take(c => c.cls === 'op', gg.shopOps), upg = take(c => c.kind === 'upg', gg.shopUpg), mv = take(c => c.cls === 'move', G.deck.filter(n => CARDS[n]?.cls === 'move').length < 4 ? gg.shopMoves : 0);   // a guaranteed move only while the deck holds fewer than 4
  const rest = take(c => c.cls !== 'conn' && !ops.includes(c) && !upg.includes(c) && !mv.includes(c), Math.max(0, RULES.offers - ops.length - upg.length - mv.length));
  const rv = shuffle(rivalCards(c => !G.conns.includes(c.name)))[0];   // one of the rival's cards, at +1 stack
  G.shop = [...conns, ...ops, ...upg, ...mv, ...rest].map(c => ({name: c.name, sold: false})); if (rv) G.shop.push({name: rv, sold: false, rival: 1});
}

/* ---------------- playing cards ---------------- */
function canPlay(k) {
  const name = G.hand[k], c = CARDS[name];
  if (G.phase !== 'play' || playsLeft() <= 0) return false;
  if (c.cls === 'conn' || c.tgt === 'none') return true;
  const t = targetsFor(name); return t.nbs.length + t.ops.length + t.intents.length + t.rops.length > 0;
}
const enhFits = (name, o) => { const on = Rules.C[name].on, op = CARDS[o.card].op; return !on || op === on || (on === 'corner' && op === 'front'); };
function targetsFor(name) {
  const c = CARDS[name], H = held(), ops = Object.values(G.ops), out = {nbs: [], ops: [], intents: [], rops: []};
  if (c.cls === 'op') out.nbs = [...H, ...IDS.filter(claimable)].filter(i => siteOptions(name, i, 1).length);
  else if (c.kind === 'upg') out.ops = ops.filter(o => o.lvl < Rules.lvlCap(G.gang, name) && (!Rules.C[name].past || o.lvl >= RT.lvlCapBase)).map(o => o.site);
  else if (c.kind === 'enh') out.ops = ops.filter(o => !o.upg.includes(name) && o.upg.length < 2 && enhFits(name, o)).map(o => o.site);
  else if (c.cls === 'move') {
    if (FXN(name) === 'Bribe') out.nbs = H.filter(i => G.nb[i].heat > 0);
    if (FXN(name) === 'Lie Low' || FXN(name) === 'Stand Firm') out.nbs = H.slice();
    if (FXN(name) === 'Lawyer Up') out.intents = G.intents.map((it, k) => [it, k]).filter(([it]) => !it.done && it.kind === 'Warrant' && !it.cancelled).map(([, k]) => k);
    if (FXN(name) === 'Push') { out.nbs = IDS.filter(j => G.nb[j].owner === 'oc'); const it = G.intents[G.round]; if (it && it.kind === 'Push' && !it.cancelled && G.nb[it.nb].owner === 'me' && !F().stand?.[it.nb]) out.nbs.push(it.nb); }
    if (FXN(name) === 'Hit') out.rops = Object.values(G.rops || {}).filter(r => G.nb[r.nb].owner === 'oc' && H.some(h => adj(h).has(r.nb))).map(r => r.site);
  }
  return out;
}
const NO_UNDO = new Set(['Push', 'Hit']);   // plays whose outcome is rolled can't be taken back
function playsMax() { return RULES.basePlays + (G.extraBought || 0); }
function playsLeft() { return G && G.phase === 'play' && !G.scoring && !G.night ? Math.max(0, Math.min(G.hand.length, playsMax() - (G.played || 0))) : 0; }   // a budget of plays each week
const playCost = () => RT.extraPlay[G.extraBought || 0] ?? 99;
function buyPlay() { if (!G || G.phase !== 'play' || G.night || G.scoring || G.cash < playCost()) return false; G.cash -= playCost(); G.extraBought = (G.extraBought || 0) + 1; if (!QUIET) { SFX.cash(); tip(`Extra play bought. ${playsLeft()} left this week.`); } render(); return true; }
function flyCard(k) { const el = $('gHand').children[k]; if (!el || UI.instant) return; const r = el.getBoundingClientRect(), to = UI.tapCtx || {x: innerWidth / 2, y: innerHeight * .4}; const gh = el.cloneNode(true); gh.className = el.className + ' flying'; Object.assign(gh.style, {position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 20, pointerEvents: 'none'}); document.body.appendChild(gh);
  gh.animate([{transform: 'none', opacity: 1}, {transform: `translate(${to.x - r.left - r.width / 2}px, ${to.y - r.top - r.height / 2}px) scale(.25) rotate(8deg)`, opacity: 0}], {duration: 200, easing: 'ease-in'}).onfinish = () => gh.remove(); }
function spend(k) { if (!QUIET) flyCard(k); if (!QUIET) UI.undo = {g: JSON.stringify(G), rs: RS, name: G.hand[k], round: G.round, week: G.week}; G.played = (G.played || 0) + 1; return G.hand.splice(k, 1)[0]; }
function canUndo() { const u = UI.undo; return u && G && G.phase === 'play' && !G.scoring && u.round === G.round && u.week === G.week && !NO_UNDO.has(u.name); }
function undo() { if (!canUndo()) return; const u = UI.undo; G = JSON.parse(u.g); RS = u.rs; UI.undo = null; UI.prev = null; UI.sel = null; UI.pending = null; UI.pick = null; tip(`Took back ${u.name}.`); render(); }
function discard(name) { if (CARDS[name].cls === 'upg') { const d = G.deck.indexOf(name); if (d >= 0) G.deck.splice(d, 1); } else G.disc.push(name); }   // upgrades and enhancements are used up
function playOnSite(k, sid) {   // a new operation on a site
  if (!QUIET) { SFX.op(CARDS[G.hand[k]]?.op); fx({site: sid, text: '', col: '#fff', ring: 1}); }   // each operation has its own sound
  const name = spend(k); place(name, sid); discard(name); if (!QUIET) { UI.linkPop = {site: sid, t0: performance.now()}; camPlaced(sid); }   // its new links show their × and fade; the camera frames it with them
  log(`${name} at ${siteLabel(SITES[sid])} (${NBD[SITES[sid].nb].name}).`);
}
function playOnOp(k, sid, silent = false) {
  const name = G.hand[k], c = CARDS[name], o = G.ops[sid];
  spend(k);
  if (c.kind === 'upg') o.lvl++;
  else if (c.kind === 'enh') o.upg.push(name);
  if (!silent && !QUIET) { camCentre(sid); SFX.card(c.kind); }
  discard(name);
}
function playOnNb(k, i) { const r = playOnNb0(k, i); if (G && !QUIET) { checkOcBroken(); if (G.ocLoot) setTimeout(() => showOcLoot(() => {}), 900); } return r; }
function playOnNb0(k, i) {
  const name = G.hand[k], c = CARDS[name];
  if (c.cls === 'op') { const s = siteOptions(name, i, 1)[0]; if (s) playOnSite(k, s.id); return; }
  if (!QUIET && FXN(name) !== 'Push') SFX.card('move');   // a push has the war's sounds
  spend(k);
  if (FXN(name) === 'Bribe') G.nb[i].heat = Math.max(0, G.nb[i].heat - 2);
  if (FXN(name) === 'Lie Low') { for (const j of held()) G.nb[j].heat = Math.max(0, G.nb[j].heat - 1); F().lielow[i] = 1; }
  if (FXN(name) === 'Stand Firm') F().standFirm[i] = 1;
  if (FXN(name) === 'Push' && G.nb[i].owner === 'me') { F().stand[i] = 1; log(`Stood firm in ${NBD[i].name}.`); }
  else if (FXN(name) === 'Push') {
    const me = pushAtk(i), them = ocDef(i), win = me > them, sc = `${num(me)} to ${num(them)}`, at = !QUIET && !UI.instant ? atNb(i) : null, wait = warFx(i, 'me', me, them, win);
    G.ocForm = (G.ocForm || 0) + (win ? -1 : 1);
    const say = t => wait ? setTimeout(() => anchored(at, () => toast(t)), wait) : toast(t);
    if (win) { const rs = ropsIn(i); rs.forEach(r => killRop(r.site)); G.nb[i].owner = 'me'; addSpoils(2, 'Took ' + NBD[i].name); const l = 'a pick of their cards at the shop'; G.stats.clash++; const cash = addLoot(RT.loot); G.cash += 2; F().pushWon = 1; say(`<b class="ok">You take ${NBD[i].name}</b> (${sc})${rs.length ? `, ${rs.length} of their spots gone` : ''}. Loot: ${fmt(cash)}, 2 stacks and ${l}.`); log(`Pushed ${RV().the} out of ${NBD[i].name}.`); }
    else {
      const mine = [...adj(i)].filter(j => G.nb[j].owner === 'me').flatMap(j => opsIn(j)).sort((a, b) => b.lvl - a.lvl)[0];
      if (mine) { const was = nameOf(mine.card), nb = mine.nb; levelDown(mine); G.nb[nb].heat = Math.min(RULES.heatMax, G.nb[nb].heat + 2); say(`<b class="bad">The push fails</b> (${sc}). Your ${was} in ${NBD[nb].name} ${G.ops[mine.site] ? 'drops a level' : 'is wrecked'}; heat +2.`); }
      else say('<b class="bad">The push fails.</b>');
      log(`Failed push on ${NBD[i].name}.`);
    }
  }
  discard(name);
}
function playOnRop(k, sid) {
  const name = spend(k), r = G.rops[sid]; if (!QUIET) SFX.card('hit'); if (!r) { discard(name); return; }
  const nm = rName(r), where = NBD[r.nb].name, near = held().filter(h => adj(h).has(r.nb));
  const me = hitAtk(sid), them = ropDef(r), ok = me > them, sc = `${num(me)} to ${num(them)}`; if (!QUIET) { hitFx(sid, ok, 1300); tallyFx({title: `Hit on the ${nm}`, me, them, win: ok, at: 0, land: 1100, hold: 1700}); }
  if (ok) { killRop(sid); addSpoils(2, 'Hit on the ' + nm); const cash = addLoot(RT.loot / 2 * GANG().hitLoot); toast(`<b class="ok">Hit:</b> the ${nm} in ${where} is gone (${sc}). Loot: ${fmt(cash)}.`); }
  else { const mine = near.flatMap(h => opsIn(h)).sort((a, b) => b.lvl - a.lvl)[0]; if (mine) G.retaliate = mine.site; toast(`<b class="bad">The hit misses</b> (${sc}). They’ll come for your ${mine ? nameOf(mine.card) : 'people'} next week.`); }
  discard(name); if (!QUIET) checkOcBroken();
}
function playOnIntent(k, idx) { if (!QUIET) SFX.card('move'); const name = spend(k), it = G.intents[idx]; it.cancelled = true; discard(name); }
function playNoTarget(k) {
  if (!QUIET) SFX.card('move'); const name = spend(k);
  if (FXN(name) === 'Street Price War') F().priceWar = 1;
  if (FXN(name) === 'Protection Racket') F().racket = 1;
  discard(name);
}
function playOnHand() {}
function playConn(k) {   // connections normally come from the shop; this handles any in hand
  if (!QUIET) SFX.card('conn'); const name = spend(k); if (G.conns.length < connSlots()) addConn(name); const d = G.deck.indexOf(name); if (d >= 0) G.deck.splice(d, 1);
}

/* ---------------- previews ---------------- */
const snap = () => JSON.stringify({played: G.played, extraBought: G.extraBought, rops: G.rops, ocForm: G.ocForm, ops: G.ops, nb: G.nb, hand: G.hand, plays: G.plays, deck: G.deck, disc: G.disc, draw: G.draw, cash: G.cash, flags: G.flags, intents: G.intents, cnt: G.cnt, conns: G.conns, nextQ: G.nextQ, stock: G.stock, routeAge: G.routeAge});
const restore = s => Object.assign(G, JSON.parse(s));
function preview(fn) {
  const s = snap(), r0 = RS, b0 = calc();
  QUIET = true; try { fn(); } catch (e) { console.error(e); } QUIET = false;
  const b1 = calc(); restore(s); RS = r0;
  let nb = null, best = 0; for (const i of IDS) { const d = (b1.heats[i] || 0) - (b0.heats[i] || 0); if (Math.abs(d) > Math.abs(best)) { best = d; nb = i; } }
  return {dv: b1.total - b0.total, dh: b1.heat - b0.heat, nb, h0: nb == null ? 0 : heatEnd(nb, b0), h1: nb == null ? 0 : heatEnd(nb, b1)};
}
function heatRisk(b = curCalc()) {   // expected loss next week: raids at heat 5 cost the two highest operations a level
  let loss = 0, top = null;
  for (const i of held()) { const h = heatPeak(i, b); if (h < RULES.warrantHeat) continue;
    const ops = opsIn(i).map(o => [o, (b.parts[o.site] || [0])[0] / Math.max(1, o.lvl)]);
    if (!ops.length) continue;
    if (h >= raidAt()) loss += raidP() * ops.sort((a, c) => c[0].lvl - a[0].lvl).slice(0, 2).reduce((a, [, v]) => a + v, 0);
    const pw = Math.min(.95, RULES.warrantP * (h - RULES.warrantHeat + 1)), worst = Math.max(...ops.map(x => x[1])); if (!top || pw * worst > top.v) top = {v: pw * worst, nb: i, pw, h};
  }
  return {raid: loss, warrant: top ? top.v : 0, nb: top?.nb, total: loss + (top ? top.v : 0)};
}
function riskOf(it) {   // what this move costs your week if it goes badly for you
  if (!it || it.cancelled || it.done) return 0;
  const o = it.site != null ? G.ops[it.site] : null;
  let fn = null;
  if ((it.kind === 'Warrant' && o && G.nb[o.nb].heat >= RULES.warrantHeat) || (it.kind === 'Hit' && o)) fn = () => levelDown(G.ops[it.site]);
  else if (it.kind === 'Push' && G.nb[it.nb].owner === 'me') fn = () => { const w = opsIn(it.nb).sort((a, b) => a.lvl - b.lvl)[0]; if (w) levelDown(w); };
  if (!fn) return 0;
  return Math.max(0, -preview(fn).dv);
}
/* ---------------- what a card does where, shown before you play it: the buff, never the dollar result ---------------- */
const num = v => String(+(+v).toFixed(Math.abs(v) < 10 ? 2 : 1));   // cuts and multipliers keep two places; totals one
function statText(B, o) {   // an operation's own number at its site
  const op = CARDS[o.card].op, st = k => Rules.stat(B, o, k);
  const v = opVals(B, o); return op === 'stash' || op === 'corner' || op === 'front' ? `${usd(v.cash)} ×${num(v.mult)}` : op === 'crew' ? `${usd(v.cash)} ⚔${v.atk} 🛡${v.def}` : `${usd(v.cash)} Base`;
}
function heatText(i, b0, b1) {   // tonight's peak (raids act on it); Warrants roll next week from the heat after cooling
  const h0 = heatPeak(i, b0), h1 = heatPeak(i, b1), e0 = heatEnd(i, b0), e1 = heatEnd(i, b1);
  return h1 !== h0 ? ` · 🔥${hv(h0)}→${hv(h1)}${h1 >= raidAt() && h0 < raidAt() ? ' ⚠ raid' : e1 >= RULES.warrantHeat && e0 < RULES.warrantHeat ? ' ⚠ warrants' : ''}` : ''; }
function tryOut(fn, read) {   // play a card on a copy of the week, read what changed, then put everything back
  const s = snap(), r0 = RS, b0 = calc(); let out = null;
  QUIET = true; try { fn(); out = read(b0, calc()); } catch (e) { console.error(e); } finally { QUIET = false; restore(s); RS = r0; }
  return out;
}
function placeInfo(k, sid) {   // a new operation on a site: its number there, the links it would make, the heat it adds
  return tryOut(() => playOnSite(k, sid), (b0, b1) => { const links = b1.links.filter(l => +l[0] === +sid || +l[1] === +sid), o = b1.B.bySite[sid];
    return {links, txt: `${statText(b1.B, o)} · ${links.length ? links.length + (links.length > 1 ? ' links' : ' link') : 'no links'}${heatText(SITES[sid].nb, b0, b1)}`}; }) || {links: [], txt: ''};
}
const ENH_KEY = {Reinforced: 'def', Armed: 'atk', Quiet: 'heat'};
function opInfo(k, sid) {   // an Upgrade or enhancement on an operation: before → after
  const name = G.hand[k], c = CARDS[name], B0 = board(), o0 = B0.bySite[sid];
  return tryOut(() => playOnOp(k, sid, true), (b0, b1) => { const o1 = b1.B.bySite[sid], key = ENH_KEY[name], heat = heatText(SITES[sid].nb, b0, b1);
    if (name === 'Express') return `+1 neighbourhood of reach${heat}`;
    if (key) return `${key === 'def' ? '🛡' : key === 'atk' ? '⚔' : '🔥'}${Rules.stat(B0, o0, key)}→${Rules.stat(b1.B, o1, key)}${heat}`;
    return `${c.kind === 'upg' ? `Lv${o1.lvl}: ` : ''}${statText(B0, o0)} → ${statText(b1.B, o1)}${heat}`; }) || '';
}
const heatPeak = (i, b) => Math.min(RULES.heatMax, Math.max(0, Math.round(G.nb[i].heat + (b.heats[i] || 0))));   // the heat the police act on tonight, before it cools
const heatEnd = (i, b) => Math.min(RULES.heatMax, heatNext(i, b.heats[i] || 0));   // where heat lands at week's end
const heatWarn = (a, b) => b >= raidAt() && a < raidAt() ? ' ⚠ raids' : b >= RULES.warrantHeat && a < RULES.warrantHeat ? ' ⚠ warrants' : '';
const pv = r => `${r.dv >= 0 ? '+' : ''}${fmt(r.dv)}${r.nb != null && Math.abs(r.h1 - r.h0) > .05 ? ` · 🔥${hv(r.h0)}→${hv(r.h1)}${heatWarn(r.h0, r.h1)}` : ''}`;

const STREET = {};   // the named street a site stands on, so players can build on one they know
function siteStreet(s) {
  if (s.id != null && STREET[DIST + s.id] !== undefined) return STREET[DIST + s.id]; const R = window.CityMap?.roads?.(); if (!R) return '';
  const P = STREET.R?.src === R ? STREET.R.v : (STREET.R = {src: R, v: R.filter(r => r.n).map(r => { const a = [r.p[0], r.p[1]], b = [1e9, 1e9, -1e9, -1e9]; for (let i = 2; i < r.p.length; i += 2) a.push(a[i - 2] + r.p[i], a[i - 1] + r.p[i + 1]); for (let i = 0; i < a.length; i += 2) { b[0] = Math.min(b[0], a[i]); b[1] = Math.min(b[1], a[i + 1]); b[2] = Math.max(b[2], a[i]); b[3] = Math.max(b[3], a[i + 1]); } return {n: r.n, a, b}; })}).v;
  let best = 160, name = ''; for (const {n, a, b} of P) { if (s.x < b[0] - best || s.x > b[2] + best || s.y < b[1] - best || s.y > b[3] + best) continue;
    for (let i = 2; i < a.length; i += 2) { const x = a[i - 2], y = a[i - 1], dx = a[i] - x, dy = a[i + 1] - y, u = Math.max(0, Math.min(1, ((s.x - x) * dx + (s.y - y) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x + dx * u - s.x, y + dy * u - s.y); if (d < best) { best = d; name = n; } } }
  return STREET[DIST + s.id] = name; }
function siteLabel(s) {
  if (s.kind === 'corner') return s.n || 'a street corner';
  if (s.kind === 'house') return s.a ? 'an apartment building' : 'a house';
  if (s.kind === 'industrial') return s.b === 'industrial' || s.b === 'warehouse' ? 'an industrial building' : 'a commercial building';
  return s.n || 'a store';
}

/* =====================================================================
   UI
   ===================================================================== */
/* ---------- art: pixel sprites from the Downtown art library (art/). Positions come from the library's JSON files ---------- */
const ARTMETA = {cards: {"Lab":{"cartel":[0,0,"lab-cartel"],"family":[32,0,"lab-family"]},"Stash House":{"cartel":[64,0,"stash-house-cartel"],"family":[96,0,"stash-house-family"]},"Corner":{"cartel":[128,0,"corner-cartel"],"family":[160,0,"corner-family"]},"Crew":{"cartel":[192,0,"crew-cartel"],"family":[224,0,"crew-family"]},"Warehouse Lab":{"any":[0,32,"warehouse-lab"]},"Mule Run":{"any":[32,32,"mule-run"]},"Enforcer":{"any":[64,32,"enforcer"]},"Back Room":{"any":[96,32,"back-room"]},"Social Club":{"any":[128,32,"social-club"]},"Front Business":{"any":[160,32,"front-business"]},"Soldier":{"any":[192,32,"soldier"]},"Bribe":{"any":[224,32,"bribe"]},"Lie Low":{"any":[0,64,"lie-low"]},"Lawyer Up":{"any":[32,64,"lawyer-up"]},"Push":{"any":[64,64,"push"]},"Hit":{"any":[96,64,"hit"]},"Stand Firm":{"any":[128,64,"stand-firm"]},"Street Price War":{"any":[160,64,"street-price-war"]},"Protection Racket":{"any":[192,64,"protection-racket"]},"Upgrade":{"any":[224,64,"upgrade"]},"Overhaul":{"any":[0,96,"overhaul"]},"Quiet":{"any":[32,96,"quiet"]},"Reinforced":{"any":[64,96,"reinforced"]},"Armed":{"any":[96,96,"armed"]},"Express":{"any":[128,96,"express"]},"Prime Spot":{"any":[160,96,"prime-spot"]},"Bulk":{"any":[192,96,"bulk"]},"Pure":{"any":[224,96,"pure"]},"Chemist":{"any":[0,128,"chemist"]},"Wholesaler":{"any":[32,128,"wholesaler"]},"Promoter":{"any":[64,128,"promoter"]},"Fence":{"any":[96,128,"fence"]},"Defence Attorney":{"any":[128,128,"defence-attorney"]},"Dirty Cops":{"any":[160,128,"dirty-cops"]},"Plaza Boss":{"any":[192,128,"plaza-boss"]},"Courier Network":{"any":[224,128,"courier-network"]},"Consigliere":{"any":[0,160,"consigliere"]},"Laundromat":{"any":[32,160,"laundromat"]},"Omerta":{"any":[64,160,"omerta"]}},
  toned: {"Enforcer":[96,160,"enforcer"],"Push":[128,160,"push"],"Armed":[160,160,"armed"],"Omerta":[192,160,"omerta"]},   // softer versions of four cards (no blood, no gun): the default; ?art=gritty shows the originals
  crop: {"armed":[4,3],"mule-run":[3,1],"warehouse-lab":[0,3],"crew-family":[2,1],"crew-cartel":[4,3],"upgrade":[4,1],"stand-firm":[4,0],"soldier":[4,1],"push":[4,2],"pure":[4,0],"courier-network":[1,4],"stash-house-cartel":[2,5],"stash-house-family":[2,5],"lab-cartel":[2,6],"lab-family":[2,6],"dirty-cops":[4,1],"fence":[4,6],"quiet":[4,3],"back-room":[4,3],"enforcer":[6,2]},   // where the 24x24 card thumbnail starts inside each 32x32 picture (default 4,4)
  icons: {"cash":[0,0],"product":[16,0],"heat":[32,0],"lab":[48,0],"stash":[64,0],"seller":[80,0],"police":[96,0],"raid":[112,0],"control_cartel":[0,16],"control_family":[16,16],"crew_cartel":[32,16],"crew_family":[48,16],"rival_cartel":[64,16],"rival_family":[80,16],"turf_war":[96,16],"lab_cartel":[112,16],"lab_family":[0,32],"stash_cartel":[16,32],"stash_family":[32,32],"seller_cartel":[48,32],"seller_family":[64,32],"storefront_cartel":[80,32],"storefront_family":[96,32],"link":[112,32],"attack":[0,48],"defence":[16,48],"police_car":[32,48],"warrant":[48,48],"push":[64,48],"hit":[80,48],"package":[96,48]},   // 16x16 map icons
  stats: {"chain":[0,0],"pkg":[11,0],"sword":[22,0],"flame":[33,0],"fist":[44,0],"hit":[55,0],"cash":[66,0],"plus":[77,0],"eye":[88,0],"badge":[99,0],"rat":[110,0],"house":[0,11],"flask":[11,11],"shop":[22,11],"corner":[33,11],"car":[44,11],"box":[55,11],"note":[66,11],"van":[77,11],"shield":[88,11],"stack":[99,11],"feed":[110,11],"repeat":[0,22],"mult":[11,22],"up":[22,22],"drop":[33,22],"cal":[44,22],"target":[55,22],"flag":[66,22],"slots":[77,22],"cards":[88,22],"swap":[99,22],"week":[110,22]}};   // 11x11 small icons, one per GLYPH key
/* the art library's later sheet rows (Dec 22): every gang's own cards and map icons */
const ART_ADD = {
  cards: {"Street Team":{"any":[0,192,"street-team"]},"Burner Phones":{"any":[32,192,"burner-phones"]},"Takeover":{"any":[64,192,"takeover"]},"Ambush":{"any":[96,192,"ambush"]},"Expand":{"any":[128,192,"expand"]},"Import Line":{"any":[160,192,"import-line"]},"Low Profile":{"any":[192,192,"low-profile"]},"Muscle In":{"any":[224,192,"muscle-in"]},"Make an Example":{"any":[0,224,"make-an-example"]},"Promotion":{"any":[32,224,"promotion"]},"Old Friends":{"any":[64,224,"old-friends"]},"Made Men":{"any":[96,224,"made-men"]},"Trap Kitchen":{"any":[128,224,"trap-kitchen"]},"Pressure Cooker":{"any":[160,224,"pressure-cooker"]},"Trap House":{"any":[192,224,"trap-house"]},"Re-Up Spot":{"any":[224,224,"re-up-spot"]},"Corner Crew":{"any":[0,256,"corner-crew"]},"Hand-to-Hand":{"any":[32,256,"hand-to-hand"]},"Day Ones":{"any":[64,256,"day-ones"]},"Shooters":{"any":[96,256,"shooters"]},"Strapped":{"any":[128,256,"strapped"]},"Eyes Out":{"any":[160,256,"eyes-out"]},"Fast Feet":{"any":[192,256,"fast-feet"]},"Hype":{"any":[224,256,"hype"]},"Run Up":{"any":[0,288,"run-up"]},"Hold the Block":{"any":[32,288,"hold-the-block"]},"Cool Off":{"any":[64,288,"cool-off"]},"Come Up":{"any":[96,288,"come-up"]},"Run the Block":{"any":[128,288,"run-the-block"]},"Corner Store":{"any":[160,288,"corner-store"]},"Plug":{"any":[192,288,"plug"]},"Rep":{"any":[224,288,"rep"]},"Fresh Faces":{"any":[0,320,"fresh-faces"]},"Bail Money":{"any":[32,320,"bail-money"]}},
  crop: {"street-team":[4,6],"takeover":[8,0],"ambush":[2,5],"import-line":[2,5],"muscle-in":[4,3],"make-an-example":[4,5],"promotion":[4,3],"old-friends":[4,2],"made-men":[4,2],"trap-kitchen":[2,7],"pressure-cooker":[4,3],"trap-house":[3,6],"re-up-spot":[4,7],"corner-crew":[4,5],"hand-to-hand":[4,3],"strapped":[4,3],"fast-feet":[7,1],"hype":[5,3],"run-up":[4,5],"hold-the-block":[4,5],"cool-off":[4,3],"come-up":[8,0],"run-the-block":[4,0],"corner-store":[4,6],"plug":[5,2],"rep":[3,1],"bail-money":[5,5]},
  icons: {"lab_bikers":[112,48],"stash_bikers":[0,64],"seller_bikers":[16,64],"storefront_bikers":[32,64],"crew_bikers":[48,64],"control_bikers":[64,64],"rival_bikers":[80,64],"lab_set":[96,64],"stash_set":[112,64],"seller_set":[0,80],"storefront_set":[16,80],"crew_set":[32,80],"control_set":[48,80],"rival_set":[64,80],"lab_prairies":[80,80],"stash_prairies":[96,80],"seller_prairies":[112,80],"storefront_prairies":[0,96],"crew_prairies":[16,96],"control_prairies":[32,96],"rival_prairies":[48,96],"lab_syndicate":[64,96],"stash_syndicate":[80,96],"seller_syndicate":[96,96],"storefront_syndicate":[112,96],"crew_syndicate":[0,112],"control_syndicate":[16,112],"rival_syndicate":[32,112]}};
for (const k of ['cards', 'crop', 'icons']) Object.assign(ARTMETA[k], ART_ADD[k]);
const GRITTY = typeof location !== 'undefined' && /[?&]art=gritty\b/.test(location.search);
const ART48 = {"Cook Site":[0,0],"Warehouse Lab":[48,0],"Drop House":[96,0],"Mule Run":[144,0],"Plaza":[192,0],"Street Team":[240,0],"Lookouts":[288,0],"Enforcer":[336,0],"Express":[0,48],"Bulk":[48,48],"Burner Phones":[96,48],"Armed":[144,48],"Takeover":[192,48],"Ambush":[240,48],"Street Price War":[288,48],"Lie Low":[336,48],"Expand":[0,96],"Chemist":[48,96],"Wholesaler":[96,96],"Fence":[144,96],"Courier Network":[192,96],"Plaza Boss":[240,96],"Import Line":[288,96],"Back Kitchen":[0,144],"Back Room":[48,144],"Cousin’s Place":[96,144],"Social Club":[144,144],"Storefront":[192,144],"Street Corner":[240,144],"Associates":[288,144],"Soldier":[336,144],"Low Profile":[0,192],"Reinforced":[48,192],"Prime Spot":[96,192],"Pure":[144,192],"Muscle In":[192,192],"Make an Example":[240,192],"Bribe":[288,192],"Protection Racket":[336,192],"Promotion":[0,240],"Overhaul":[48,240],"Consigliere":[96,240],"Laundromat":[144,240],"Omerta":[192,240],"Promoter":[240,240],"Old Friends":[288,240],"Made Men":[336,240],"Trap Kitchen":[0,288],"Pressure Cooker":[48,288],"Trap House":[96,288],"Re-Up Spot":[144,288],"Corner Crew":[192,288],"Hand-to-Hand":[240,288],"Day Ones":[288,288],"Shooters":[336,288],"Strapped":[0,336],"Eyes Out":[48,336],"Fast Feet":[96,336],"Hype":[144,336],"Run Up":[192,336],"Hit":[240,336],"Hold the Block":[288,336],"Cool Off":[336,336],"Come Up":[0,384],"Run the Block":[48,384],"Corner Store":[96,384],"Plug":[144,384],"Rep":[192,384],"Fresh Faces":[240,384],"Bail Money":[288,384]};   // tattoo-style card art (art chat, Dec 23): name → [x, y] on art/sheets/sheet_cards_48.png, shown whole at 1x; cards not on it keep the old art
const ART48_SIZE = [384, 432];
const SHEET = {};   // the three sprite sheets; skipped where there is no page (the simulator)
if (typeof Image !== 'undefined') for (const [k, src] of [['cards', 'art/cards32.png'], ['icons', 'art/icons16.png'], ['stats', 'art/stats11.png']]) { const im = new Image(); im.onload = () => { im.ok = true; SPR.clear(); PW.clear(); window.CityMap?.redraw?.(); }; im.src = src; SHEET[k] = im; }
const SPSZ = {icons: 16, stats: 11};
function cardArt(name, gang) {   // [x, y, cropX, cropY] in the card atlas, or null for a card without art
  name = Rules.C[name]?.art || name; const t = !GRITTY && ARTMETA.toned[name], a = ARTMETA.cards[name], v = t || (a && (a[gang] || a.any || Object.values(a)[0])); if (!v) return null;
  const cr = ARTMETA.crop[v[2]] || [4, 4]; return [v[0], v[1], cr[0], cr[1]]; }
const OUTL = new Map();
function outlined(sheet, key, col) {   // a sprite with a 1-pixel outline traced around its shape in col ('r,g,b'), cached at 1x
  const ck = sheet + key + col; let c = OUTL.get(ck); if (c) return c; const im = SHEET[sheet], p = ARTMETA[sheet][key], n = SPSZ[sheet]; if (!im?.ok || !p) return null;
  c = document.createElement('canvas'); c.width = c.height = n + 2; const g = c.getContext('2d'); g.drawImage(im, p[0], p[1], n, n, 1, 1, n, n);
  if (col) { const W = n + 2, d = g.getImageData(0, 0, W, W), a = d.data, o = new Uint8ClampedArray(a), [r, gg, b] = col.split(',').map(Number), solid = (X, Y) => X >= 0 && Y >= 0 && X < W && Y < W && a[(Y * W + X) * 4 + 3] > 40;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (a[i + 3] > 40) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) { o[i] = r; o[i + 1] = gg; o[i + 2] = b; o[i + 3] = 255; } }
    d.data.set(o); g.putImageData(d, 0, 0); }
  if (OUTL.size > 200) OUTL.clear(); OUTL.set(ck, c); return c; }
const spK = (g, scale) => { const dpr = Math.abs(g.getTransform().a) || 1; return Math.max(1, Math.round(scale * dpr)) / dpr; };   // CSS px per sprite pixel, a whole number of device pixels
function spr(g, sheet, key, x, y, scale = 1, col = null, alpha = 1) {   // draw a sprite centred on x, y, crisp at any screen density; returns its width, or 0 if the art hasn't loaded
  const c = outlined(sheet, key, col); if (!c) return 0; const dpr = Math.abs(g.getTransform().a) || 1, w = c.width * spK(g, scale);
  const x0 = Math.round((x - w / 2) * dpr) / dpr, y0 = Math.round((y - w / 2) * dpr) / dpr, sm = g.imageSmoothingEnabled, ga = g.globalAlpha;
  g.imageSmoothingEnabled = false; g.globalAlpha = ga * alpha; g.drawImage(c, x0, y0, w, w); g.imageSmoothingEnabled = sm; g.globalAlpha = ga; return w; }
const MAPICON = {lab: 'lab', stash: 'stash', corner: 'seller', front: 'storefront', crew: 'crew'};
const ICONGANGS = ['cartel', 'family', 'set', 'bikers', 'prairies', 'syndicate'];   // gangs with their own map icons; one without borrows whichever set the other side isn't using
const iconGang = gang => ICONGANGS.includes(gang) ? gang : ([G?.gang, G?.rival].includes('cartel') ? 'family' : 'cartel');
const opIcon = (op, gang) => `${MAPICON[op] || 'stash'}_${iconGang(gang || 'cartel')}`;   // each gang's own building for each job
const RIVALOP = {industrial: 'lab', house: 'stash', car: 'stash', corner: 'corner', store: 'front', bar: 'front'};   // a rival spot's site kind → the job it does
const spHTML = (k, cls = '') => { const p = ARTMETA.stats[k]; return p ? `<i class="gl sp ${cls}" style="background-position:${-p[0] / 11}em ${-p[1] / 11}em" aria-hidden="true"></i>` : ''; };
/* ---- ui: UI state, toasts, card faces, map effects and fights ---- */
const UI = {sel: null, pending: null, inspect: null, opts: [], hits: [], layer: 'control', toasts: []};
window.__game = {get G() { return G; }, phone: (...a) => phone(...a), render: () => render(), ropsIn: i => ropsIn(i), pushChance: i => pushChance(i), turfSlots: () => turfSlots(), atNb: i => atNb(i), atSite: s => atSite(s), moveFx: it => moveFx(it), resolveRound: () => resolveRound(), calc, CARDS, SITES: () => SITES, IDS: () => IDS, NBD: () => NBD, targetsFor, canPlay, siteOptions, UI,
  api: {clickCard: k => clickCard(k), tapNb: i => GameTapNb(i), tapOp: s => GameTapOp(s), tapSite: s => GameTapSite(s), tapIntent: k => clickIntent(k), endWeek: () => doEndWeek(true), round: () => { clearTimeout(roundTimer); roundTimer = 0; resolveRound(); }, toShop: () => UI.toShop(), next: () => UI.next(), buy: n => UI.buy(n), reroll: () => UI.reroll(), begin: s => begin(s)}};

let QUIET = false;
const insL = () => +((lastIns || '').split(',')[2] || 0);  /* left inset: the hand's corner */
function screenOf(wx, wy) { const M = window.__map; if (!M) return null; const [t, b] = (lastIns || '0,0').split(',').map(Number), l = insL(); return {x: l + (innerWidth - l) / 2 + (wx - M.V.x) * M.V.s, y: t + (innerHeight - t - b) / 2 - (wy - M.V.y) * M.V.s}; }
const atSite = sid => { const s = SITES[sid]; return s ? screenOf(s.x / 1000, s.y / 1000) : null; };
const atNb = i => NBD[i] ? screenOf(NBD[i].c[0] / 1000, NBD[i].c[1] / 1000) : null;
const atCard = k => { const el = $('gHand').children[k]; if (!el) return null; const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top}; };
function anchored(pos, fn) { const old = UI.tapCtx; UI.tapCtx = pos || old; try { return fn(); } finally { UI.tapCtx = old; } }
function anchorBox(el, ax, ay, below) {  /* place a pop-up beside a point (viewport px): above it, or below if asked or if there's no room; zoom-aware */
  const z = parseFloat(getComputedStyle(el).zoom) || 1; Object.assign(el.style, {left: '0px', top: '0px', right: 'auto', bottom: 'auto'});
  const r = el.getBoundingClientRect(), w = r.width, h = r.height, gap = 10; let y = below ? ay + gap : ay - h - gap;
  if (!below && y < 8) y = ay + gap; else if (below && y + h > innerHeight - 8) y = ay - h - gap;
  y = Math.max(8, Math.min(innerHeight - h - 8, y)); const x = Math.max(8, Math.min(innerWidth - w - 8, ax - w / 2));
  el.style.left = x / z + 'px'; el.style.top = y / z + 'px'; }
function toastAt(t, x, y) { if (QUIET || !t) return; t = rvn(t); if (G?.night && UI.nightOn) { (UI.nightLog = UI.nightLog || []).push(t); return; } document.querySelectorAll('.gtip').forEach(x => x.remove()); $('gToast').innerHTML = ''; const el = document.createElement('div'); el.className = 'g gtip'; el.innerHTML = t; document.body.appendChild(el);
  el.style.maxWidth = Math.min(280, innerWidth - 16) + 'px'; anchorBox(el, x, y);
  setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3000); }
function toast(t) { if (QUIET) return; t = rvn(t); if (G?.night && UI.nightOn) { (UI.nightLog = UI.nightLog || []).push(t); return; } /* the night shows only the map; what happened is listed in the shop */ if (UI.tapCtx) return toastAt(t, UI.tapCtx.x, UI.tapCtx.y); $('gToast').innerHTML = ''; document.querySelectorAll('.gtip').forEach(x => x.remove()); const el = document.createElement('div'); el.className = 'gt'; el.innerHTML = t; $('gToast').prepend(el); setTimeout(() => el.remove(), 4200); while ($('gToast').children.length > 3) $('gToast').lastChild.remove(); }

// ---- card art: drop 32x32 PNGs into art/cards/<slug>.png and list the name here; until then a pixel placeholder is drawn ----
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const CARDGLYPH = {Hit: 'hit', Bribe: 'cash', 'Lie Low': 'eye', 'Lawyer Up': 'badge', 'Stand Firm': 'shield', Push: 'fist', 'Street Price War': 'cash', 'Protection Racket': 'shop',
  Upgrade: 'up', Overhaul: 'up', Quiet: 'eye', Reinforced: 'shield', Armed: 'fist', Express: 'car', 'Prime Spot': 'target', Bulk: 'box', Pure: 'flask',
  Chemist: 'flask', Wholesaler: 'box', Promoter: 'note', Fence: 'stack', 'Defence Attorney': 'badge', 'Dirty Cops': 'badge', 'Plaza Boss': 'flag', 'Courier Network': 'van', Consigliere: 'house', Laundromat: 'shop', Omerta: 'eye'};
const CONNGLYPH = c => Rules.C[c]?.glyph || CARDGLYPH[FXN(c)] || 'house';
const ARTC = {};
function artURL(name) {
  const key = name + '|' + (G?.gang || ''); if (ARTC[key]) return ARTC[key];   // a drawn stand-in for a card the art library hasn't drawn yet
  const c = CARDS[name], col = cardCol(name), k = c.op ? opGlyph(name) : Rules.C[name]?.glyph || CARDGLYPH[FXN(name)] || {upg: 'plus', move: 'hit', conn: 'badge', op: 'box'}[c.cls];
  const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d');
  g.fillStyle = '#16191e'; g.fillRect(0, 0, 32, 32); g.fillStyle = col; g.globalAlpha = .28; for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if ((x + y) % 2 === 0 && y > 18 + ((x * 7) % 5)) g.fillRect(x, y, 1, 1);
  g.globalAlpha = 1; g.save(); g.translate(5, 5); g.scale(22 / 24, 22 / 24); g.lineWidth = 3.4; g.lineCap = g.lineJoin = 'square'; g.strokeStyle = '#05070a'; g.stroke(new Path2D(GLYPH[k])); g.lineWidth = 2; g.strokeStyle = '#f1f3f6'; g.stroke(new Path2D(GLYPH[k])); g.restore();
  const im = g.getImageData(0, 0, 32, 32), d = im.data; for (let i = 0; i < d.length; i += 4) { const l = d[i] + d[i + 1] + d[i + 2]; if (l > 520) { d[i] = d[i + 1] = d[i + 2] = 241; } else if (l > 260 && l <= 520) { const h = col.match(/\w\w/g).map(x => parseInt(x, 16)); d[i] = h[0]; d[i + 1] = h[1]; d[i + 2] = h[2]; } d[i + 3] = 255; }
  g.putImageData(im, 0, 0); return (ARTC[key] = cv.toDataURL());
}
const half = v => { const w = Math.floor(v + 1e-9), f = v - w > .25 ? '½' : ''; return (w ? w : '') + f || '0'; };
const KWX = {   // icon, value, meaning: what a card does at a glance
  Bribe: [['flame', '−2', 'Heat in one of your neighbourhoods']], 'Lie Low': [['flame', '−1', 'Heat everywhere'], ['eye', 'off', 'one neighbourhood sells nothing this week']],
  'Lawyer Up': [['badge', 'stop', 'a Warrant this week']], Push: [['fist', 'push', 'a rival neighbourhood next door, or +4 defence at home']], Hit: [['hit', 'hit', 'a rival spot next to your turf']],
  'Stand Firm': [['shield', '+3', '🛡 in one neighbourhood this week']], 'Street Price War': [['cash', '+1', 'Street Value on your border Corners this week']], 'Protection Racket': [['cash', '$15', 'per empty neighbour of your Fronts, this week']],
  Upgrade: [['up', '+1', 'level, up to 3']], Overhaul: [['up', '+1', 'level past 3, up to 10']],
  Quiet: [['flame', '−1', 'Heat here']],
  'Defence Attorney': [['flame', '−1', 'Heat per neighbourhood with a full line']], 'Dirty Cops': [['badge', '3', 'police raid rival turf from heat 3']],
 };
function kwFor(name) {   // operations: their level-1 numbers, read from rules.js
  const own = Rules.C[name]?.kw || KWX[name] || KWX[FXN(name)]; if (own) return own; const c = CARDS[name]; if (c.cls !== 'op') return [];
  const op = Rules.OPS[c.op], m = Rules.C[name].mod || {}, v = k => { const x = m[k] ?? op[k]; return Array.isArray(x) ? x[0] : x; }, heat = c.op === 'front' && GANG().frontHeat === 0 ? 0 : v('heat'), o = [];
  { const x = opVals(null, null, name); o.push(['cash', `$${fmt(x.cash).replace('$', '')}${x.mult != null ? ' ×' + num(x.mult) : ''}`, c.op === 'lab' ? 'Base: its own $, and what each line starts from' : c.op === 'stash' ? 'its own $; cut multiplies every line through it' : c.op === 'crew' ? 'its own $; guards every line in reach (no skim)' : 'its own $; Street Value multiplies every line it sells'], ['link', `${x.links}`, c.op === 'lab' ? 'lines it can run' : c.op === 'stash' ? 'sellers it can feed' : c.op === 'crew' ? 'links (none)' : 'feeds it can take']); }
  if (heat) o.push(['flame', `+${heat}`, 'Heat']);
  return o; }
function liveStat(name) { if (!G || !G.nb || FXN(name) !== 'Protection Racket') return ''; const fr = new Set(Object.values(G.ops || {}).filter(o => CARDS[o.card].op === 'front').map(o => o.nb)), e = new Set(); for (const i of fr) for (const j of adj(i)) if (!G.nb[j].owner) e.add(j); return `<span class="live">now ${fmt(15 * e.size)}</span>`; }
function adFor(name) {   // every operation's attack and defence at level 1 (rules.js), shown on its card
  const c = CARDS[name]; if (c.cls !== 'op') return []; const op = Rules.OPS[c.op], m = Rules.C[name].mod || {}, v = k => { const x = m[k] ?? op[k]; return (Array.isArray(x) ? x[0] : x) + (k === 'atk' ? GANG().atkAdd || 0 : GANG().defAdd || 0); };
  return [['sword', `${v('atk')}`, 'attack: pushes from here'], ['shield', `${v('def')}`, 'defence: holds against Hits and Pushes']]; }
const kwLegend = name => [...kwFor(name), ...adFor(name)].map(([i, v, d]) => `<span class="kl">${i === 'link' ? i16('link') : svg(i)}<b>${v}</b><em>${d}</em></span>`).join('');
const FRAME = {op: 'op', move: 'move', upg: 'upg', conn: 'conn'};
// one set of numbers for every operation, on its card (level 1, or live once placed) and in its tap info: $ (own hand, plus the mult on Stashes and sellers), ⚔, 🛡, 🔥, links
function opVals(B, o, name) {
  B = B || (G?.nb ? board() : null); if (!o) { const c = Rules.C[name]; o = {card: name, op: c.op, lvl: 1, enh: [], nb: -1, site: -1}; }
  const G0 = B || {gang: G?.gang || 'cartel', held: new Set(), conns: [], week: 1, connAt: {}, border: new Set(), rivalNbs: new Set()}, st = k => Rules.stat(G0, o, k), op = o.op;
  const heat = op === 'front' && Rules.GANGS[G0.gang].frontHeat === 0 ? 0 : st('heat') + RT.lvlHeat * Math.max(0, o.lvl - 3);
  return {cash: Rules.hand(G0, o, true), mult: op === 'stash' ? st('cut') : op === 'corner' || op === 'front' ? st('street') : null, atk: st('atk'), def: st('def'), heat: Math.round(heat * 10) / 10,
    links: op === 'lab' || op === 'stash' ? st('out') : op === 'crew' ? 0 : st('inn')}; }
const i16 = k => { const p = ARTMETA.icons[k] || [0, 0]; return `<i class="i16" style="background-position:${-p[0]}px ${-p[1]}px"></i>`; };
function statRow(v, all) {   // the stat row: $ (and mult), then heat and links; all = also ⚔ and 🛡 (the card shows those on its plates)
  const n = x => String(+(+x).toFixed(2)), m = v.mult != null ? `<em>×${n(v.mult)}</em>` : '';
  return `<span class="sr"><span class="s$">${i16('cash')}<b>${fmt(v.cash)}</b>${m}</span><span class="s2">${all ? `${i16('attack')}<b>${v.atk}</b>${i16('defence')}<b>${v.def}</b>` : ''}${i16('heat')}<b>${n(v.heat)}</b>${i16('link')}<b>${v.links}</b></span></span>`; }
const wearX = n => { let h = 7; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `${-100 * (h % 6)}px`; };   // card wear (art chat): one of six patterns, always the same for the same card
function cardFace(name, live) {   // live: {B, o} for a placed operation, so its card shows its numbers now
  const ov = CARDS[name].op ? opVals(live?.B, live?.o, name) : null;   // the framed card (100x136): art, type, name, attack and defence plates (operations) or one number plate, and a panel of stats; all text is live
  const c = CARDS[name], gang = c.gang || G?.gang || 'cartel', fr = FRAME[c.cls] || 'upg', a = cardArt(name, gang), kw = kwFor(name), ad = adFor(name), nm = nameOf(name), hy = t => String(t).replace(/−/g, '-');   // the pixel font has no minus sign
  const a48 = ART48[name], art = a48 ? `background-image:url(art/sheets/sheet_cards_48.png);background-size:${ART48_SIZE[0]}px ${ART48_SIZE[1]}px;background-position:${-a48[0]}px ${-a48[1]}px;image-rendering:pixelated` : a ? `background-image:url(art/cards32.png);background-size:512px 704px;background-position:${-(a[0] + a[2]) * 2}px ${-(a[1] + a[3]) * 2}px` : `background-image:url(${artURL(name)});background-size:64px 64px;background-position:-8px -8px`;
  const plate = c.op ? [ov.atk, ov.def].map((v, k) => `<b class="${k ? 'pd' : 'pa'}${String(v).length > 1 ? ' sm' : ''}">${v}</b>`).join('') : kw.length ? `<span class="pn">${svg(kw[0][0])}<b class="${hy(kw[0][1]).length > 3 ? 'sm' : ''}">${hy(kw[0][1])}</b></span>` : '';
  const row = [], desc = c.op ? Rules.C[name]?.face || '' : Rules.C[name]?.face || (kw.length ? kw[0][2] : c.stat);   // one short, complete sentence; operations keep their stat icons above it
  const tag = c.op ? STAGE[c.op] : c.kind === 'enh' ? 'enhance' : CLS[c.cls][0];
  return `<span class="cf" style="--fr:url(art/fronts/${gang}-${fr}.png);--wx:${wearX(name)}"><span class="ca" style="${art}"></span><span class="cl">${tag}</span><b class="cn${nm.length > 11 ? ' l2' : ''}">${nm}</b>${plate}<span class="cp${c.op ? ' op' : ''}">${c.op ? statRow(ov) : ''}${row.length ? `<span class="cr">${row.map(([i, v]) => `<span class="kw">${svg(i)}<b>${hy(v)}</b></span>`).join('')}</span>` : ''}<span class="cd${row.length ? '' : ' c4'}">${hy(iconize(desc || ''))}</span></span></span>`; }
function cardHTML(name, extra = '', compact = false) {   // the face; outside the hand also the full legend and rules text beside it
  const c = CARDS[name], kw = kwFor(name).length;
  return rvn(`${cardFace(name)}${compact ? '' : `<span class="ci">${kw ? `<span class="kleg">${kwLegend(name)}</span>` : ''}<span class="tx">${iconize(c.text)}</span>${liveStat(name)}</span>`}${extra}`); }
UI.fx = [];
function fx(o) { UI.fx.push({t0: performance.now() + (o.delay || 0), ...o}); (window.CityMap?.redrawOverlay || window.CityMap?.redraw)?.call(window.CityMap); }
function diffFx(b, night = false) {  // compare with the last state the player saw and animate what changed; true if anything did
  if (G.phase !== 'play' && !night) return false;  // keep changes from scoring/results for when the map is back in view
  let changed = false;
  const prev = UI.prev, now = {seed: G.seed, own: {}, heat: {}, ops: {}, total: b.total};
  IDS.forEach(i => { now.own[i] = G.nb[i].owner; now.heat[i] = G.nb[i].heat; });
  for (const o of Object.values(G.ops)) now.ops[o.site] = {lvl: o.lvl, take: (b.parts[o.site] || [0])[0]};
  if (prev && prev.seed === G.seed) {
    IDS.forEach(i => {
      if (prev.own[i] !== now.own[i] && UI.warMask?.nb !== i) UI.tour = (UI.tour || []).concat(i);
      if (prev.own[i] !== now.own[i]) { changed = true; const src = [...adj(i)].find(j => now.own[j] === now.own[i] && now.own[i]); fx({nb: i, spread: now.own[i] === 'me' ? meCol() : now.own[i] === 'oc' ? themCol() : '200,200,200', from: src, dur: 1500, delay: UI.warMask?.nb === i ? Math.max(0, UI.warMask.t - performance.now()) : 0}); }
      const dh = now.heat[i] - prev.heat[i];
      if (dh >= .3) fx({nb: i, blob: '255,130,50', k: Math.min(1, dh / 4), dur: 1400, label: `🔥+${hv(dh)}`});
      if (dh <= -.5) fx({nb: i, blob: '120,190,255', k: Math.min(1, -dh / 4), dur: 1100, shrink: 1});
    });
    for (const sid in now.ops) { const p = prev.ops[sid], n = now.ops[sid];
      if (!p || n.lvl > p.lvl) fx({site: +sid, text: !p ? '' : `Lv${n.lvl}`, col: '#ffffff', ring: 1}); }   // no dollar figures while planning: the night's count reveals Cash
    for (const sid in prev.ops) if (!now.ops[sid]) fx({site: +sid, text: 'Lost', col: '#ff8b80', ring: 2, dead: SITES[sid]});
  }
  UI.prev = now;
  if (night) { UI.tour = null; return changed; }  // the camera stays on the whole district
  const go = CAM_MS + 150; let end = 1600;
  if (G.pendingRaids?.length && !G.scoring) { const rs = G.pendingRaids; G.pendingRaids = null; rs.forEach((sid, n) => setTimeout(() => SFX && (SITES[sid] && raidFx(sid)), go + n * 1500)); end = Math.max(end, rs.length * 1500 + 1600); UI.tour = (UI.tour || []).concat(rs.map(sid => SITES[sid]?.nb).filter(x => x != null)); }
  if (UI.tour && UI.tour.length && !UI.instant && !G.scoring) { const ids = [...new Set(UI.tour)]; UI.tour = null; const back = viewBox();
    camNb(ids, 2); setTimeout(() => { if (ids.some(i => G.nb[i].owner === 'me')) SFX.cash(); else SFX.steps(); }, go - 200);
    setTimeout(() => camTo(back, 1), go + end); }
}
function tallyFx(o) {  // o: {title, me, them, win, at, land, hold}: no dice, a tug of war — both totals count up, the bar tips to the bigger one
  if (QUIET || UI.instant) return; const el = $('gTally'), me = Math.max(0, o.me), them = Math.max(0, o.them), share = me / Math.max(1e-9, me + them);
  clearTimeout(UI.tlT); UI.tlT = setTimeout(() => {
    el.innerHTML = `<div class="tt"><b>${rvn(o.title)}</b></div><div class="tw"><span class="y">You <b>0</b></span><span class="n">${RV().short} <b>0</b></span></div><div class="tb"><i class="y"></i><i class="n"></i><u></u></div><div class="tr">&nbsp;</div>`;
    el.classList.add('on'); const [bm, bt] = el.querySelectorAll('.tw b'), [fy, fn] = el.querySelectorAll('.tb i'), t0 = performance.now();
    const step = () => { const k = Math.min(1, (performance.now() - t0) / o.land), e = 1 - Math.pow(1 - k, 3), s = .5 + (share - .5) * e; try { SFX.tick(k); } catch (_) {}
      bm.textContent = Math.round(me * e); bt.textContent = Math.round(them * e); fy.style.width = (100 * s) + '%'; fn.style.width = (100 * (1 - s)) + '%';
      if (k < 1) return requestAnimationFrame(step);
      el.querySelector('.tr').innerHTML = o.win ? `<b class="ok">${me === them ? 'Tied: you hold' : `Yours by ${Math.max(1, Math.round(me - them))}`}</b>` : me === them ? `<b class="bad">Tied: the defender holds</b>` : `<b class="bad">Theirs by ${Math.max(1, Math.round(them - me))}</b>`; };
    step(); }, o.at);
  clearTimeout(UI.tlT2); UI.tlT2 = setTimeout(() => el.classList.remove('on'), o.at + o.land + o.hold);
}
const rollOf = g => Math.floor(100 * (1 - phi(g)));  // a normal draw g → crew member 0-99; win ⇔ roll < 100p
function warPlan(i, who) {  // which sites fight, and where the lines meet (further into the side more likely to lose)
  const pt = sid => ({x: SITES[sid].x / 1000, y: SITES[sid].y / 1000}), cen = j => ({x: NBD[j].c[0] / 1000, y: NBD[j].c[1] / 1000});
  const mineNear = [...adj(i)].filter(j => G.nb[j].owner === 'me'), ocNear = [...adj(i)].filter(j => G.nb[j].owner === 'oc');
  const mw = o => o.lvl + (isCrew(o) ? 3 : 0);
  const mine = o => Object.assign(pt(o.site), {w: mw(o)}), theirs = r => Object.assign(pt(r.site), {w: rStr(r)});
  let att, def;
  if (who === 'me') { att = mineNear.flatMap(j => opsIn(j)).map(mine); def = ropsIn(i).map(theirs).concat(ocNear.flatMap(j => ropsIn(j)).map(r => Object.assign(theirs(r), {w: rStr(r) * .5})));
    if (!att.length && mineNear.length) att = [Object.assign(cen(mineNear[0]), {w: 1})]; }
  else { att = ocNear.flatMap(j => ropsIn(j)).map(theirs); def = opsIn(i).map(mine).concat(mineNear.flatMap(j => opsIn(j)).map(o => Object.assign(mine(o), {w: mw(o) * .5})));
    if (!att.length && ocNear.length) att = [Object.assign(cen(ocNear[0]), {w: 1})]; }
  if (!def.length) def = [Object.assign(cen(i), {w: 1})]; if (!att.length) att = [Object.assign(cen(i), {w: 1})];
  att = att.sort((a, b) => b.w - a.w).slice(0, 6); def = def.sort((a, b) => b.w - a.w).slice(0, 6);
  const wc = a => { const W = a.reduce((t, q) => t + q.w, 0) || 1; return {x: a.reduce((t, q) => t + q.x * q.w, 0) / W, y: a.reduce((t, q) => t + q.y * q.w, 0) / W}; };
  const A = wc(att), B = wc(def), q = who === 'me' ? (pushMargin(i) > 0 ? .7 : .3) : (holdMargin(i) >= 0 ? .3 : .7), f = .3 + .4 * q;
  let m = {x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f}; if (RD.ready) { const n = nearestNode(m.x, m.y); if (n >= 0) m = {x: RD.x[n], y: RD.y[n]}; }
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1, u = {x: (B.x - A.x) / L, y: (B.y - A.y) / L};
  att.forEach(a => a.path = route(a.x, a.y, m.x, m.y)); def.forEach(a => a.path = route(a.x, a.y, m.x, m.y));
  return {att, def, meet: m, u};
}
function warFx(i, who, me, them, win) {  // a fight on the map: your total and theirs (from your side), no dice; returns ms until the outcome lands
  const p = me / Math.max(1e-9, me + them);
  if (QUIET || UI.instant || !window.__map) return 0;
  const P = warPlan(i, who), dur = wDur(), d0 = wD0(), back = viewBox(), all = [...P.att, ...P.def, P.meet];
  const bb = all.reduce((a, q) => [Math.min(a[0], q.x), Math.min(a[1], q.y), Math.max(a[2], q.x), Math.max(a[3], q.y)], [1e9, 1e9, -1e9, -1e9]);
  const street = NA.can() ? NA.plan(P, who === 'me' ? p : 1 - p) : null;
  if (street) { UI.street = street; camTo(null, 1, CAM_MS, true, {s: NA.streetS(), x: P.meet.x, y: P.meet.y}); setTimeout(() => { if (UI.street === street) UI.street = null; }, d0 + dur + 100); }
  else camTo([bb[0] - .12, bb[1] - .12, bb[2] + .12, bb[3] + .12], 1.2);
  const wait = d0 + dur * .78; UI.warMask = {nb: i, owner: G.nb[i].owner, wait, t: performance.now() + wait};
  fx({war: P, street, who: who === 'me' ? 'me' : 'OC', p: p, m: me - them, win, dur, delay: d0}); SFX.war({d0, dur, wait, who, win}); try { RAIN.event('war', d0 + 200); RAIN.event('warHit', wait); } catch (_) {}
  tallyFx({title: who === 'me' ? `Push on ${NBD[i].name}` : `${RV().short} push on ${NBD[i].name}`, me, them, win, at: d0, land: dur * .72, hold: dur * .28 + 1200});
  // (the war's own sound set covers the clash and the outcome)
  setTimeout(() => window.CityMap?.redraw?.(), wait); setTimeout(() => { UI.warMask = null; }, wait + 900);
  setTimeout(() => camTo(back, 1), d0 + dur + 500);
  return wait;
}
function hitFx(sid, ok, lag = 500) {
  const r = G.rops[sid], st = SITES[sid]; if (!r || !st) return; const from = held().filter(h => adj(h).has(r.nb)).flatMap(h => opsIn(h)).sort((a, b) => b.lvl - a.lvl)[0];
  if (from) fx({nb: from.nb, link: [from.site, sid], col: '255,90,80', dur: 900});
  fx({site: sid, text: ok ? 'GONE' : 'MISSED', col: ok ? '#7ee08a' : '#ff6a5a', big: 1, dur: 1500, delay: lag}); setTimeout(() => ok ? SFX.bang() : SFX.knock(), lag + 50);
}
function raidFx(sid) {
  const st = SITES[sid]; if (!st) return; const tx = st.x / 1000, ty = st.y / 1000;
  const paths = [0, 2.1, 4.2].map(a => route(tx + .55 * Math.cos(a + G.week), ty + .55 * Math.sin(a + G.week), tx, ty));
  fx({site: sid, raid: paths, dur: 2600}); SFX.siren(); setTimeout(() => SFX.knock(), 900); setTimeout(() => SFX.bang(), 1250);
  try { RAIN.event(UI.raidKind?.[sid] || 'raid', 1250); if (UI.raidKind) delete UI.raidKind[sid]; } catch (_) {}
}
/* ---- night: the night sequence, camera and quota counter ---- */
const NT = [];  // the night's timers, so a tap can skip straight to the ledger
const nt = (fn, ms) => { const id = setTimeout(() => { const k = NT.indexOf(id); if (k >= 0) NT.splice(k, 1); fn(); }, ms); NT.push(id); return id; };
const ntClear = () => { NT.splice(0).forEach(clearTimeout); };
function nightOn(on) { if (!!UI.nightOn === on) return; UI.nightOn = on; UI.nightT0 = performance.now(); if (mapSrc() === 'pixel' && hasPixel()) try { window.CityMap?.setStageSource?.('pixel', {palette: on ? 'night' : 'day', name: pixName()}); } catch (_) {} try { window.CityMap?.invalidate?.(); } catch (_) {} /* streetlights on or off */ document.body.classList.toggle('night', on); try { SFX.night(on); } catch (_) {} try { RAIN.night(on); } catch (_) {}
  if (on && !UI.instant) { CAM.id = null; camEnd(); UI.camLock = true; const fade = $('gFade'), bb = nbBox(IDS);  // dip to dark, frame the district while hidden, then settle in
    fade.classList.add('on'); nt(() => { const M = window.__map, top = Math.round(($('gTop').querySelector('.hud') || $('gTop')).getBoundingClientRect().bottom) + 8; window.CityMap?.setInsets?.({top, bottom: 8, left: 0}); lastIns = `${top},8,0`;  /* the night keeps the day's left margin: the count sits there */ { const v = homeView(true); if (v) { setLimits(v.s); camTo(null, 1, 0, true, v); } }   /* straight to the night's frame while dark: no zoom out and back in */ if (M) { M.T.s = M.V.s; window.CityMap?.redraw?.(); } }, 480);
    nt(() => fade.classList.remove('on'), 640); }  // margins stay as they are: changing them mid-glide forced a redraw
  if (!on) { UI.camLock = false; lastIns = ''; }  // the day's margins come back with the next render
  (window.CityMap?.redrawOverlay || window.CityMap?.redraw)?.call(window.CityMap); }
const nightK = () => { const k = Math.min(1, (performance.now() - (UI.nightT0 || 0)) / 1200), e = k * k * (3 - 2 * k); return UI.nightOn ? e : 1 - e; };
const BD_DAY = .72, BD_NIGHT = .95; let bdLast = -1;
/* The night, as a list of steps. Each step does its work and returns how long it plays; the next starts when it ends.
   Skip (a tap) clears the timers and resolves whatever is left at once. */
const NIGHT_IN = 2000, NIGHT_GAP = 900;  // the slow pull-out before anything happens; the pause between steps
function runNight() {
  UI.focus = null; UI.skipped = false; UI.sel = null; G.night = true; G.scoring = 1;
  const parts = calc().parts; UI.hubOp = Object.values(G.ops).sort((a, c) => (parts[c.site] || [0])[0] - (parts[a.site] || [0])[0])[0] || null;
  nightOn(true); render(); precomputeRunners(); UI.linkPop = null;
  const steps = [() => NIGHT_IN + 500];  // the dip, the settle, a breath before the first move
  for (let r = G.round; r < RULES.plays; r++) steps.push(threatCam, threatStep);
  borderWars().forEach(w => steps.push(() => warCam(w), () => warStep(w)));
  if (bossWeek()) steps.push(bossWarStep);
  steps.push(() => { G.warsDone = 1; return 0; }, nightBack, runnersStep, countStep);
  const go = k => { if (k >= steps.length || G.phase !== 'play') return; let ms = 0; try { ms = steps[k]() || 0; } catch (e) { console.error('night step failed', e); } nt(() => go(k + 1), ms); };  // a failed step is skipped, never a frozen night
  go(0);
}
function threatStep() {  // the next opponent move plays out, then lands
  const it = G.intents[G.round];
  if (!it || it.kind === 'Quiet' || it.cancelled) { resolveRound(); render(); return 0; }
  const fight = it.kind === 'Push' && it.who === 'OC' && G.nb[it.nb]?.owner === 'me', lead = 300, dur = fight ? wD0() + wDur() + 900 : lead + 2400 * NS;
  UI.nowK = G.round; render();
  nt(() => { moveFx(it); render(); if (!fight && it.who === 'OC' && it.kind !== 'Hit') try { RAIN.event(it.kind === 'Push' ? 'warHit' : 'war', 900); } catch (_) {} }, lead);
  nt(() => { UI.nowK = null; resolveRound(); render(); }, dur);
  return dur + NIGHT_GAP;
}
function warStep([i, j, by]) {  // a border fight, played slowly: the lines run along the streets, thunder rolls, then the result lands
  if (G.nb[i].owner !== 'me' || G.nb[j].owner !== 'oc') return 0;
  const r = rollWar(i, j, by), tgt = by === 'me' ? j : i; UI.warSlow = 1.6;
  const wait = warFx(tgt, by === 'me' ? 'me' : 'OC', r.me, r.them, r.win); UI.warSlow = 1;
  nt(() => { resolveWar(i, j, by, r); G.warsDone = 1; render(); }, wait);
  return wait + 1200 + NIGHT_GAP; }
function bossWarStep() {  // boss week: the all-out war, before the count (about 8 s). An intro card, fighters run from every front, both totals count up, the bar tips, turf changes hands
  if (G.bossDone || !bossWeek()) return 0;
  const t = warTotals(), win = t.win, n0 = G.events.length, T0 = 1500, lop = Math.abs(t.margin) / Math.max(1, t.me + t.them) > .2, dur = lop ? 2800 : 4200, wait = T0 + dur * .78, H = held();
  titleCard('War', `<img class="emb" alt="" src="art/gangs/${G.rival}-emblem.png">${GANG().name} vs ${rivalBoss()}`); camHome(CAM_MS, true);
  let fronts = IDS.filter(j => G.nb[j].owner === 'oc' && H.some(h => adj(h).has(j)));   // every border with them; with none, the rival turf nearest your own
  if (!fronts.length) { const oc = IDS.filter(j => G.nb[j].owner === 'oc'); if (oc.length && H.length) fronts = [oc.reduce((a, j) => Math.min(...H.map(h => dkm(h, j))) < Math.min(...H.map(h => dkm(h, a))) ? j : a)]; }
  const share = t.me / Math.max(1e-9, t.me + t.them); let main = null;
  if (NA.can() && fronts.length) try { const W = warPlan(fronts[0], 'me'); main = NA.plan(W, share, true); main.big = 1; UI.street = main; nt(() => camTo(null, 1, CAM_MS, true, {s: NA.streetS(), x: W.meet.x, y: W.meet.y}), 300); nt(() => { UI.street = null; }, T0 + dur + 100);
    fx({war: W, street: main, who: 'me', boss: 1, p: share, m: t.margin, win, dur, delay: T0}); } catch (e) { console.error(e); main = null; UI.street = null; }
  if (!main) fronts.slice(0, 4).forEach((j, n) => { try { fx({war: warPlan(j, 'me'), who: 'me', boss: 1, nopill: n > 0, p: share, m: t.margin, win, dur, delay: T0 + n * 120}); } catch (e) { console.error(e); } });
  try { SFX.war({d0: T0, dur, wait, who: 'me', win}); RAIN.event('war', T0 + 200); RAIN.event('warHit', wait); } catch (_) {}
  tallyFx({title: `War with ${rivalBoss()}`, me: t.me, them: t.them, win, at: T0, land: dur * .72, hold: dur * .28 + (lop ? 900 : 1700)});
  nt(() => { resolveBossWar(); G.bossDone = 1; strobe(win ? 'win' : 'police'); render(); G.events.slice(n0).forEach(e => toast(e)); }, wait);
  return T0 + dur + (lop ? 900 : 1700) + NIGHT_GAP;
}
function runnersStep() {   // the night follows the money: each Lab sends its Base down its lines, Stashes multiply by their cut, sellers by Street Value, sellers mark up and the cash floats away
  const b = calc(), B = b.B, L = b.links, opOf = sid => B.bySite[sid], op = sid => CARDS[opOf(sid).card].op, path = l => Rules.sitePath(l[0], l[1]);
  const dur = p => Math.max(1100, Math.min(2200, 900 + p.reduce((a, q, i) => i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0) * 1400)) * NS;
  const labs = [...new Set(L.filter(l => op(l[0]) === 'lab').map(l => l[0]))], stashes = [...new Set(L.filter(l => op(l[0]) === 'stash').map(l => l[0]))], sellers = [...new Set(L.filter(l => l[2] === 'sell').map(l => l[1]))];
  const lone = B.ops.filter(o => o.op !== 'crew' && !L.some(l => +l[0] === +o.site || +l[1] === +o.site) && (b.share[o.site] || 0) >= 1);
  UI.nightCalc = b; countOpen(b);
  const made = Object.fromEntries(labs.map(s => [s, Rules.stat(B, opOf(s), 'base')])), madeAll = Object.values(made).reduce((a, v) => a + v, 0) || 1, loneP = lone.reduce((a, o) => a + (b.share[o.site] || 0), 0), linkP = Math.max(0, b.product - loneP);
  const run = (from, t0, col) => { let end = t0; for (const l of L.filter(l => from.includes(l[0]))) { const p = path(l), d = dur(p); nt(() => fx({runner: p, dur: d, col}), t0); end = Math.max(end, t0 + d); } return end; };
  // stage 1: each Lab sends its Base down its lines; Base Value counts up as the parcels leave
  labs.forEach((s, n) => nt(() => { fx({site: +s, text: `${fmt(made[s])} Base`, col: '#d9c8ff', big: 1, dur: 1500}); countAdd(linkP * made[s] / madeAll); }, n * 120));
  lone.forEach((o, n) => nt(() => { fx({site: o.site, text: `+${fmt(b.share[o.site])}`, col: '#7ee08a', big: 1, dur: 1500}); countAdd(b.share[o.site]); }, n * 120));
  const t1 = run(labs, 500, '190,120,255') + 200;
  // stage 2: Stashes cut, then pass the product on
  nt(() => { stashes.forEach(s => fx({site: +s, text: `×${num(Rules.stat(B, opOf(s), 'cut'))} cut`, col: '#be78ff', big: 1, dur: 1500})); stampRow('m'); }, t1);
  const t2 = stashes.length ? run(stashes, t1 + 500, '255,194,74') + 200 : t1;
  // stage 3: sellers mark up; each seller's cash floats away
  nt(() => { sellers.forEach(s => fx({site: +s, text: `×${num(Rules.stat(B, opOf(s), 'street'))} Street Value`, col: '#ffc24a', big: 1, dur: 1400})); stampRow('x'); }, t2);
  nt(() => { sellers.forEach(s => fx({site: +s, text: `+${fmt(b.share[s] || 0)}`, col: '#7ee08a', big: 1, dur: 1700})); SFX.cash(); }, t2 + 900);
  { const hot = Math.max(0, ...IDS.map(i => G.nb[i].owner === 'me' ? G.nb[i].heat : 0)), n = 1 + (hot >= 3) + (Math.random() < .4);  /* Math.random: weather only, never the game's dice */
    for (let q = 0; q < n; q++) nt(() => { try { RAIN.event('war', 0); } catch (_) {} }, 400 + Math.random() * Math.max(800, t2)); }
  render(); return t2 + 2000;
}
function stampRow(cls) { const r = $('gCount').querySelector('.cr.' + cls); if (r && !r.classList.contains('in')) { r.classList.add('in'); SFX.stamp(); } }
function countStep() {  // the big count, then the week is scored
  countFx(UI.nightCalc || calc(), () => { UI.stashTot = null; UI.nightCalc = null; G.scoring = 0; endWeek(); render(); });
  return 0;
}
function skipNight() { if (document.body.classList.contains('tallied')) return;  // tap during the night: resolve everything now and go to the shop
  if (!G || G.phase !== 'play' || !G.night) return;
  ntClear(); UI.street = null; $('gFade').classList.remove('on'); try { RAIN.skip(); SFX.stopWar(); } catch (_) {} UI.fx = []; UI.stashTot = null; $('gCount').classList.remove('on'); $('gTally').classList.remove('on'); G.scoring = 0;
  const was = UI.instant; UI.instant = true; UI.skipped = true;
  UI.nowK = null; UI.nightCalc = null;
  try { resolveRound(); } finally { UI.instant = was; }
  if (G.phase === 'results') UI.showResults();  // straight to the shop, as after a full night
  render();
}
function precomputeRunners() {  // route every operation to its drop during the threats, so the runners start without a hitch
  const ops = Object.values(G.ops), st = ops.filter(o => CARDS[o.card].op === 'stash'); let k = 0;
  const step = () => { for (let n = 0; n < 3 && k < ops.length; n++, k++) { const o = ops[k], d = dropFor(o, st, ops); if (d && d !== o) route(SITES[o.site].x / 1000, SITES[o.site].y / 1000, SITES[d.site].x / 1000, SITES[d.site].y / 1000); } if (k < ops.length) nt(step, 30); };
  nt(step, 60);
}
function dropFor(o, stashes, ops) {  // where an operation's runner takes the money: nearest Stash House, else your biggest earner
  const s0 = SITES[o.site]; if (stashes.length) return stashes.reduce((a, c) => dist(SITES[c.site], s0) < dist(SITES[a.site], s0) ? c : a);
  return UI.hubOp && G.ops[UI.hubOp.site] ? UI.hubOp : o;
}
function countOpen(b) {  // the count opens as night falls: Base Value ticks up first (S1), then Cut (S2) and Street Value (S3) stamp, then Cash
  const el = $('gCount'), tot = b.total, q = quota(), ok = tot >= q;
  el.innerHTML = `<div class="cr"><span>Base Value</span><b id="cT">$0</b></div><div class="cr m"><span>× Cut</span><b>${b.cut.toFixed(1)}</b></div><div class="cr x"><span>× Street Value</span><b>${b.street.toFixed(1)}</b></div>${b.loot ? `<div class="cr l"><span>+ Loot</span><b>${fmt(b.loot)}</b></div>` : ''}<div class="ct"><b>${usd(tot)}</b><em class="${ok ? 'ok' : 'bad'}">${ok ? `quota ${usd(q)} met` : `${usd(Math.ceil(q - tot))} short of ${usd(q)}`}</em></div>`;
  el.classList.add('on'); UI.countT = 0; UI.countN = 0; UI.countK = 1; }   // the night feeds Base Value in raw dollars
function countAdd(t) {  // one sale lands: Base Value ticks up and a note plays, a step higher each time
  UI.countT += t; const el = $('cT'); if (!el) return; el.textContent = fmt(UI.countT * (UI.countK || 0)); el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); SFX.note(UI.countN++); }
function countFx(b, after) {  // Base Value settles on its true total, then × Cut, × Street Value, then Cash against the quota
  const el = $('gCount'); if (!el.classList.contains('on')) countOpen(b); const cT = el.querySelector('#cT'); if (cT) cT.textContent = fmt(b.product);
  const rows = [...el.querySelectorAll('.cr:not(:first-child):not(.in)')]; rows.forEach((r, n) => nt(() => { r.classList.add('in'); SFX.stamp(); }, 300 + n * 600));   // rows the night already stamped stay
  const tAt = 300 + rows.length * 600 + 250; nt(() => { el.querySelector('.ct').classList.add('in'); SFX.chord(); }, tAt);
  nt(() => { const go = document.createElement('button'); go.className = 'gbig cgo'; go.setAttribute('aria-label', 'Continue to the shop'); go.textContent = '▶'; el.appendChild(go); document.body.classList.add('tallied');  // the count holds until the player taps on
    go.onclick = e => { e.stopPropagation(); go.remove(); document.body.classList.remove('tallied'); el.classList.remove('on'); after(); }; }, tAt + 900);
}
const curCalc = () => UI.bh || (UI.bh = calc(G.badBatch));  // the board's scoring as of the last render
function curTg() {  // targets for the selected card, cached until the next render
  if (!G || G.phase !== 'play' || UI.sel === null || G.hand[UI.sel] == null) return null;
  const k = UI.ver + '|' + UI.sel + '|' + G.hand[UI.sel]; if (UI.tgK !== k) { UI.tgK = k; UI.tgV = targetsFor(G.hand[UI.sel]); } return UI.tgV;
}
let ambT = 0, lastInput = performance.now(); const IDLE_MS = 20000, overlay = () => (window.CityMap?.redrawOverlay || window.CityMap?.redraw)?.call(window.CityMap);
const ambient = () => { if (ambT || document.hidden === true || (!UI.nightOn && performance.now() - lastInput > IDLE_MS)) return; ambT = setTimeout(() => { ambT = 0; overlay(); }, UI.nightOn ? 66 : 125); };  /* background motion: ~8 fps while planning, 15 at night; rests after 20 s without input and while the app is in the background */
['pointerdown', 'keydown', 'wheel'].forEach(t => addEventListener(t, () => { const idle = performance.now() - lastInput > IDLE_MS; lastInput = performance.now(); if (idle) overlay(); }, {capture: true, passive: true}));
try { document.addEventListener('visibilitychange', () => { if (document.hidden === false) overlay(); }); } catch (_) {}  // background motion (patrols, watches) at ~15 fps
const CAM_MS = 1000, WAR_D0 = CAM_MS + 150, WAR_DUR = 3400;  // camera moves, then the animation plays, then the camera returns
const NS = 1.3;  // the night runs 30% slower than daytime animations
const wD0 = () => UI.camLock ? (NA.can() ? 1150 : 400) : WAR_D0, wDur = () => (UI.camLock ? WAR_DUR * NS : WAR_DUR) * (UI.warSlow || 1);  // at night the camera is locked on the whole district
const CAM = {id: null, moving: false};
const camEnd = () => { if (CAM.moving) { CAM.moving = false; try { window.CityMap?.endCameraMove?.(); } catch (_) {} } };
const nbBox = ids => { const NB = window.__map?.NB(); let bb = [1e9, 1e9, -1e9, -1e9]; for (const i of [].concat(ids)) { const b = NB?.[i]?.bb; if (b) bb = [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])]; } return bb[0] < 1e8 ? bb : null; };
function homeSettle() {   // still on the whole-district view, but the hand or the bar has changed since: ease to the new fit
  const a = UI.atHome; if (!a || CAM.moving || UI.camLock || UI.instant || UI.pending || !['play', 'setup'].includes(G?.phase)) return; const v = homeView(false); if (v && (Math.abs(v.s / a.s - 1) > .04 || Math.hypot(v.x - a.x, v.y - a.y) * v.s > 14)) camHome(450); }
function camTo(bb, pad = 1.2, ms = CAM_MS, force = false, to = null) {  // eased glide of position and zoom; cancelled by the player touching the map. to = {x, y, s} overrides the fit; to.minS sets a closest-fit floor
  const M = window.__map; if ((!bb && !to?.s) || (UI.camLock && !force)) return; UI.atHome = null; if (!M || UI.instant) { if (bb) window.CityMap?.flyTo?.({bbox: bb, pad}); return; }
  const [t, b] = (lastIns || '0,0').split(',').map(Number), FW = Math.max(100, innerWidth - insL()), FH = Math.max(100, innerHeight - t - b);
  let s1, x1, y1; if (to?.s) ({s: s1, x: x1, y: y1} = to); else { const w = Math.max(bb[2] - bb[0], .05) * pad, h = Math.max(bb[3] - bb[1], .05) * pad; s1 = Math.max(20, Math.min(6000, Math.max(to?.minS || 0, Math.min(FW / w, FH / h)))); x1 = (bb[0] + bb[2]) / 2; y1 = (bb[1] + bb[3]) / 2; }
  { const q = window.CityMap?.snapS?.(s1); if (q && q <= s1 * 1.001 && (!to?.s || q > s1 * .8)) s1 = q; }   // a pixel-art map rests only on whole-pixel zoom steps: round the target down before the glide
  window.GameZooms = [window.GameZooms?.[0], s1];
  const x0 = M.V.x, y0 = M.V.y, s0 = M.V.s, t0 = performance.now(), id = {}; CAM.id = id;
  if (!CAM.moving) { CAM.moving = true; try { window.CityMap?.beginCameraMove?.(); } catch (_) {} }
  const step = now => { if (CAM.id !== id) return; const k = ms > 0 ? Math.min(1, (now - t0) / ms) : 1, e = (1 - Math.cos(Math.PI * k)) / 2;  // gentle ease in and out
    M.V.x = x0 + (x1 - x0) * e; M.V.y = y0 + (y1 - y0) * e; M.V.s = s0 * Math.pow(s1 / s0, e); if (M.T) M.T.s = M.V.s; window.CityMap?.redraw?.(); if (k < 1) requestAnimationFrame(step); else { CAM.id = null; camEnd(); } };
  requestAnimationFrame(step);
}
const camNb = (ids, pad = 1.5, ms = CAM_MS) => camTo(nbBox(ids), pad, ms);
function camFrame(bb, {pad = 1.2, minS = 0, maxS = 900, ms = 700, avoid = null} = {}) {   // fit a box into the screen space the hand and any open panel leave free
  const M = window.__map; if (!M || !bb || UI.camLock) return; if (UI.instant) return camTo(bb, pad, 0);
  const c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], w = Math.max(bb[2] - bb[0], .05) * pad / 2, h = Math.max(bb[3] - bb[1], .05) * pad / 2, P = []; for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) P.push([c[0] + i * w, c[1] + j * h]);
  const v = fitView(P, uiBlocks([...HUD, ...HAND]).concat(avoid && !avoid.hidden ? uiBlocks([avoid.id]) : []), 10, maxS, {minS, home: nbBox(IDS)}); camTo(null, 1, ms, false, v);
}
const HUD = ['wBox', 'qBox', 'xBox', 'kBox', 'cBox', 'gConns', 'gMenu'], HAND = ['gHandWrap', 'gEnd', 'gSwap', 'gUndo', 'gPlays'];
function freeArea(avoid) {   // the biggest clear rectangle of map: above the hand and its buttons, or beside them; then below or beside an open panel
  const W = innerWidth, H = innerHeight, t = +((lastIns || '0').split(',')[0]) || 0; let hb = null;
  for (const id of ['gHandWrap', 'gPlace', 'gEnd', 'gSwap', 'gUndo', 'gSkip']) { const e = $(id); if (!e || e.hidden || e.closest('[hidden]')) continue; const q = e.getBoundingClientRect(); if (q.width < 2 || q.height < 2 || q.top >= H) continue; hb = hb ? {L: Math.min(hb.L, q.left), T: Math.min(hb.T, q.top), R: Math.max(hb.R, q.right)} : {L: q.left, T: q.top, R: q.right}; }
  const sz = a => Math.min(a.R - a.L, a.B - a.T) * Math.sqrt((a.R - a.L) * (a.B - a.T)), full = {L: 0, T: t, R: W, B: H - 8};
  let A = full; if (hb) { const above = {L: 0, T: t, R: W, B: hb.T - 8}, beside = {L: hb.R + 8, T: t, R: W, B: H - 8}; A = sz(above) >= sz(beside) ? above : beside; }
  const r = avoid && !avoid.hidden ? avoid.getBoundingClientRect() : null;
  if (r && r.width && r.right > A.L && r.left < A.R && r.bottom > A.T && r.top < A.B) { const below = {...A, T: Math.max(A.T, r.bottom + 8)}, right = {...A, L: Math.max(A.L, r.right + 8)}; A = sz(below) >= sz(right) ? below : right; }
  return A; }
function camCentre(sid) {   // glide to a dot being looked at, keeping the zoom
  const M = window.__map, st = SITES[sid]; if (!M || !st || UI.instant) return; const x = st.x / 1000, y = st.y / 1000, e = 1 / M.V.s;
  requestAnimationFrame(() => { if (!inClear([[x, y]], $('gChoose'))) camFrame([x - e, y - e, x + e, y + e], {minS: M.V.s, maxS: M.V.s, ms: 450, avoid: $('gChoose')}); });
}
function inClear(pts, avoid, m = 34) { const A = freeArea(avoid); return pts.every(([x, y]) => { const p = screenOf(x, y); return p && p.x > A.L + m && p.x < A.R - m && p.y > A.T + m && p.y < A.B - m; }); }
function camPlaced(sid) {   // just placed: its neighbourhood and everything it links to, in the space the hand leaves free
  const st = SITES[sid]; if (!window.__map || !st || UI.instant) return;
  requestAnimationFrame(() => {   // next frame: the site list has closed, so the free space is measured as it will be
    if (!G?.ops[sid]) return; const pts = [[st.x / 1000, st.y / 1000]]; for (const l of curCalc().links) if (+l[0] === +sid || +l[1] === +sid) { const o = SITES[+l[0] === +sid ? l[1] : l[0]]; pts.push([o.x / 1000, o.y / 1000]); }
    const bb = nbBox(st.nb).slice(); for (const [x, y] of pts) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
    if (!inClear(pts)) camFrame(bb, {pad: 1.12, maxS: 420 * (UI.auto || 1), ms: 600}); });
}
function camLine(sid) {   // a tapped operation: frame every site on its line (all operations linked to it, directly or through others)
  const L = curCalc().links, seen = new Set([+sid]), q = [+sid];
  while (q.length) { const x = q.pop(); for (const l of L) { const o = +l[0] === x ? +l[1] : +l[1] === x ? +l[0] : null; if (o != null && !seen.has(o)) { seen.add(o); q.push(o); } } }
  let bb = [1e9, 1e9, -1e9, -1e9]; for (const s of seen) { const st = SITES[s]; bb = [Math.min(bb[0], st.x / 1000), Math.min(bb[1], st.y / 1000), Math.max(bb[2], st.x / 1000), Math.max(bb[3], st.y / 1000)]; }
  const c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], half = Math.max(bb[2] - bb[0], bb[3] - bb[1], .35) / 2;   // at least a few blocks around a lone operation
  camFrame([c[0] - half, c[1] - half, c[0] + half, c[1] + half], {pad: 1.5, maxS: 700 * (UI.auto || 1)});
}
function uiBlocks(ids) {   // the parts of the screen the interface covers
  const out = []; for (const id of ids) { const e = $(id); if (!e || e.hidden || e.closest('[hidden]')) continue; const q = e.getBoundingClientRect(); if (q.width > 2 && q.height > 2 && q.top < innerHeight && q.left < innerWidth) out.push([q.left - 6, q.top - 6, q.right + 6, q.bottom + 6]); } return out; }
let HOODPT = null;   // points that stand for each neighbourhood: its centre and its outline drawn in towards it, so small clips at the edge are allowed but no neighbourhood hides
function hoodPoints() {
  const NB = window.__map?.NB(), key = DIST; if (HOODPT?.key === key) return HOODPT.v; if (!NB) return []; const v = [], ar = IDS.map(i => NB[i]?.a || 0).sort((a, b) => a - b), med = ar[ar.length >> 1] || 1;
  for (const i of IDS) { const n = NB[i]; if (!n) continue; const c = [n.lx, n.ly], k = .6 * Math.min(1, Math.sqrt(2 * med / (n.a || med))), b = n.bb; v.push(c);
    for (const [x, y] of [[b[0], c[1]], [b[2], c[1]], [c[0], b[1]], [c[0], b[3]]]) v.push([c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]); }
  HOODPT = {key, v}; return v; }
const FIT = {key: '', v: null};
function fitView(pts, blocks, top, maxS, {minS = 0, home = null} = {}) {   // the closest view that keeps every point on screen and clear of the interface, as near the middle of the free space as it can sit
  const W = innerWidth, H = innerHeight, [t, b] = (lastIns || '0,0').split(',').map(Number), l = insL(), M = 12, key = [W, H, lastIns, top, maxS | 0, minS | 0, !!home, DIST, pts.length, pts.flat().map(v => v.toFixed(2)).join(), blocks.flat().map(v => Math.round(v / 12)).join()].join('|'); if (FIT.key === key) return FIT.v;
  let bb = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of pts) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
  const bw = Math.max(.2, bb[2] - bb[0]), bh = Math.max(.2, bb[3] - bb[1]), hit = (x, y) => x < M || x > W - M || y < top || y > H - M || blocks.some(q => x > q[0] && x < q[2] && y > q[1] && y < q[3]);
  let fx = 0, fy = 0, fn = 0; for (let i = 0; i < 24; i++) for (let j = 0; j < 14; j++) { const x = W * (i + .5) / 24, y = H * (j + .5) / 14; if (!hit(x, y)) { fx += x; fy += y; fn++; } } fx = fn ? fx / fn : W / 2; fy = fn ? fy / fn : H / 2;
  const full = Math.min(maxS, (W - 2 * M) / bw, (H - top - M) / bh), steps = (window.CityMap?.zoomSteps?.() || []).filter(v => v <= full).sort((p, q) => q - p), free = Array.from({length: 24}, (_, k) => full * Math.pow(.96, k));
  if (minS) { free.length = 0; free.push(Math.min(maxS, minS)); steps.length = 0; }
  const want = s => { if (!home) return [fx, fy]; const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2, cl = (v, a, z) => a > z ? (a + z) / 2 : Math.max(a, Math.min(z, v));   // near the district's edge, lean in rather than show the dark outside
    const L = cl(cx - fx / s, home[0] - .15, home[2] + .15 - W / s), T = cl(cy + fy / s, home[1] - .15 + H / s, home[3] + .15); return [(cx - L) * s, (T - cy) * s]; };
  let best = null; const tryS = s => { const [ax, ay] = want(s); const w = bw * s, h = bh * s, x0 = M, x1 = W - M - w, y0 = top, y1 = H - M - h; let r = null; if (x1 < x0 - .5 || y1 < y0 - .5) return null;
    for (let i = 0; i <= 18; i++) for (let j = 0; j <= 14; j++) { const ox = x0 + Math.max(0, x1 - x0) * i / 18, oy = y0 + Math.max(0, y1 - y0) * j / 14, d = Math.hypot(ox + w / 2 - ax, oy + h / 2 - ay); if (r && d >= r.d) continue; let ok = true; for (const [x, y] of pts) if (hit(ox + (x - bb[0]) * s, oy + (bb[3] - y) * s)) { ok = false; break; } if (ok) r = {d, ox, oy, s}; }
    return r; };
  const first = a => { for (const v of a) { const r = tryS(v); if (r) return r; } return null; }, any = first(free), step = any && first(steps.filter(v => v > any.s * .85 && v <= any.s * 1.06)); best = step || any;   // a whole-pixel zoom step when one is close, else exactly what fits
  if (!best) { const s = minS || full * .5; best = {s, ox: fx - bw * s / 2, oy: fy - bh * s / 2}; }
  const VCX = l + (W - l) / 2, VCY = t + (H - t - b) / 2; FIT.key = key; return FIT.v = {s: best.s, x: bb[0] + (VCX - best.ox) / best.s, y: bb[3] - (VCY - best.oy) / best.s}; }
function homeView(night) {  /* the whole district as large as it goes with every neighbourhood clear of the hand and the bar; by night a little closer, on the operations, beside the count */
  const M = window.__map; if (!M || !nbBox(IDS)) return null; const hud = uiBlocks(HUD), top = 10;
  if (!night) return fitView(hoodPoints(), hud.concat(uiBlocks(['gHint', ...HAND])), top, 400);
  const z = UI.scale || 1, count = [0, innerHeight * .2, 190 * z, innerHeight * .8], P = [...Object.values(G.ops), ...Object.values(G.rops || {})].map(o => SITES[o.site]).filter(Boolean).map(p => [p.x / 1000, p.y / 1000]), day = fitView(hoodPoints(), hud.concat([count]), top, 400);
  return P.length ? fitView(P.concat(held().map(i => [NBD[i].c[0] / 1000, NBD[i].c[1] / 1000])), hud.concat([count]), top + 24, day.s * 1.3) : day; }
const camHome = (ms = CAM_MS, night = !!UI.nightOn) => { const v = homeView(night); if (!v) return; if (typeof setLimits === 'function') setLimits(v.s); window.GameZooms = [v.s]; camTo(null, 1, ms, night, v); UI.atHome = night ? null : v; };
function nightCam(ids) {  // at night: zoom 50% closer than the district view, centred on the hoods in play
  const d = nbBox(IDS), h = nbBox(ids); if (!d || !h || UI.instant) return false;
  const cx = (h[0] + h[2]) / 2, cy = (h[1] + h[3]) / 2, w = (d[2] - d[0]) / 3, hh = (d[3] - d[1]) / 3;
  camTo([cx - w, cy - hh, cx + w, cy + hh], 1.06, CAM_MS, true); return true; }
const nightBack = () => { if (UI.instant) return 0; camHome(CAM_MS, true); return CAM_MS; };
function threatCam() { const it = G.intents[G.round]; if (!it || it.kind === 'Quiet' || it.cancelled || it.nb == null) return 0; return nightCam(it.nb) ? CAM_MS : 0; }
function warCam([i, j]) { if (G.nb[i].owner !== 'me' || G.nb[j].owner !== 'oc') return 0; return nightCam([i, j]) ? CAM_MS : 0; }
addEventListener('pointerdown', e => { if (e.target?.id === 'c') { CAM.id = null; UI.atHome = null; camEnd(); } }, true); addEventListener('wheel', () => { UI.atHome = null; CAM.id = null; camEnd(); }, {capture: true, passive: true});
function viewBox() { const M = window.__map; if (!M) return null; const [t, b] = (lastIns || '0,0').split(',').map(Number), w = (innerWidth - insL()) / 2 / M.V.s, h = (innerHeight - t - b) / 2 / M.V.s; return [M.V.x - w, M.V.y - h, M.V.x + w, M.V.y + h]; }
function moveFx(it) {  // an opponent move sweeps onto the map before it lands
  if (!it || it.kind === 'Quiet' || it.cancelled || it.nb == null) return;
  const ns = UI.camLock ? NS : 1, fx = o => fx0(Object.assign(o, {dur: (o.dur || 1300) * ns, delay: (o.delay || 0) * ns}));
  if (UI.camLock) fx({nb: it.nb, ping: it.who === 'OC' ? '255,90,80' : '90,150,255', big: 1, dur: 1700, delay: 150});
  if (it.who === 'OC') { SFX.car(); setTimeout(() => SFX.steps(), 1100); } else SFX.siren();
  if (it.who === 'OC' && it.kind === 'Push' && G.nb[it.nb].owner === 'me') { const win = F().example || holdMargin(it.nb) >= 0; warFx(it.nb, 'oc', defence(it.nb), ocAtk(it.nb), win); return; }
  if (it.who === 'OC') { const oc = IDS.filter(j => G.nb[j].owner === 'oc'); const src = oc.length ? oc.reduce((a, j) => dkm(j, it.nb) < dkm(a, it.nb) ? j : a) : null;
    fx({nb: it.nb, arrow: '235,80,70', from: src, dur: 2200}); fx({nb: it.nb, blob: '235,80,70', k: .8, dur: 1200, delay: 500}); }
  else { fx({nb: it.nb, sweep: '90,150,255', dur: 1400}); fx({nb: it.nb, ping: '255,75,75', dur: 1300, delay: 100}); fx({nb: it.nb, ping: '75,139,255', dur: 1300, delay: 450}); fx({nb: it.nb, blob: '90,150,255', k: .7, dur: 1200, delay: 400}); }
}
const fx0 = o => fx(o);
const dkm = (a, b) => Math.hypot(NBD[a].c[0] - NBD[b].c[0], NBD[a].c[1] - NBD[b].c[1]);
let qAnim = 0;
function drawQuota() { const q = UI.q, hr = UI.hr; $('hHeat').innerHTML = q.plan && hr && hr.nb != null ? `${svg('flame', 'fl')}<small>risk</small>` : ''; $('hQuota').innerHTML = q.plan ? `<small>Quota </small>${fmt(q.quota)}` : `${fmt(UI.qShown)}<small> / ${fmt(q.quota)}</small>`; }
function tickQuota() {
  const q = UI.q; if (q.plan) { UI.qShown = 0; UI.qWeek = G.week; return drawQuota(); }
  if (UI.qShown == null || UI.qWeek !== G.week) { UI.qShown = q.tot; UI.qWeek = G.week; }
  if (Math.abs(UI.qShown - q.tot) < 1) { UI.qShown = q.tot; drawQuota(); return; }
  if (qAnim) return;
  const from = UI.qShown, t0 = performance.now(), dur = 380; if (q.tot > from + 1) SFX.cash();
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); UI.qShown = from + (UI.q.tot - from) * e; drawQuota();
    if (k < 1) qAnim = requestAnimationFrame(step); else { qAnim = 0; UI.qShown = UI.q.tot; drawQuota(); } };
  qAnim = requestAnimationFrame(step);
}
/* ---- hud: render(): top bar, hand, panels ---- */
function warText(t) {   // the boss-week chip's breakdown: both totals, the chance, and what's at stake
  const s = warStakes(), nm = a => a.map(i => NBD[i].name).join(' and ');
  return `<b>War tonight with ${rivalBoss()}: ${t.win ? `you win ${byText(t.margin)}` : t.margin === 0 ? 'tied, and ties go to them' : `you lose, ${byText(t.margin)}`}.</b><br>You ${Math.round(t.me)}: every operation's ⚔ + 1.5 × 🛡 ${Math.round(t.ops)}${t.firm ? ` · Stand Firm +${t.firm}` : ''}${t.push ? ` · Push won +${t.push}` : ''}.`
    + ` ${RV().The} ${Math.round(t.them)}: ${t.nOc} neighbourhoods ${Math.round(t.turf)} · their crews ${Math.round(t.army)} · attack ${Math.round(t.atk)}.`
    + `<br><span class="ok">Win: ${s.theirs.length ? nm(s.theirs) + ', ' : ''}loot ${fmt(s.loot)} and ${RT.war.stacks} stacks.</span> <span class="bad">Lose: your operations in ${nm(s.mine) || 'your weakest turf'} drop a level, and any left empty go to them.</span>`;
}
const WINTER_WEEK = 13;   // the late season, snow or overcast (CITY.late), in every city: Daniel, Dec 23
function winterSync() {   // week 13 brings the first snow; loading a later week, or starting again, changes season without the show
  const W = window.WinterArt; if (!W || G.phase !== 'play') return; const win = G.week >= WINTER_WEEK, last = UI.lastWeek; UI.lastWeek = G.week; if (win === W.on) return;
  const show = win && !UI.nightOn && !UI.instant && last === G.week - 1; W.sync(win ? 'winter' : 'summer', show); try { RAIN.season(); } catch (_) {} }
function render() {
  UI.ver = (UI.ver || 0) + 1;
  if (G) winterSync();
  if (!G) { window.CityMap?.redraw?.(); return; }
  const b = calc(G.badBatch); UI.bh = b;
  diffFx(b);
  $('hWeek').innerHTML = `${Math.min(G.week, RULES.weeks)}<small>/${RULES.weeks}</small>`; $('wBox').classList.toggle('war', bossWeek());
  { const on = bossWeek() && G.phase === 'play' && !G.bossDone, t = on ? warTotals() : null; $('xBox').hidden = !on;   // boss week: the war's exact chance, live as you plan
    if (on) { setHTML($('hWar'), `${t.margin > 0 ? '+' : t.margin < 0 ? '−' : ''}${t.margin ? Math.max(1, Math.round(Math.abs(t.margin))) : 0}`); $('xBox').classList.toggle('ok', t.win); const im = $('hWarImg'); if (im.dataset.g !== G.rival) { im.dataset.g = G.rival; im.src = `art/gangs/${G.rival}-emblem.png`; } } UI.war = t; }
  UI.risk = G.phase === 'play' && !G.scoring ? G.intents.filter(x => !x.done).reduce((a, x) => a + riskOf(x), 0) : 0;
  const paid = (G.phase === 'results' || G.phase === 'shop') && G.lastQ != null, tot = paid ? G.lastTake : b.total + G.carry, safe = tot - UI.risk;
  UI.q = {tot, safe, quota: paid ? G.lastQ : quota(), risk: UI.risk, plan: (G.phase === 'play' || G.phase === 'setup') && !paid}; UI.hr = G.phase === 'play' && !paid ? heatRisk(b) : null; tickQuota();   // while planning the chip shows only the quota: the night's count is where Cash is revealed
  $('hBar').style.width = Math.min(100, 100 * Math.max(0, safe) / quota()) + '%';
  $('hRisk').style.width = Math.max(0, Math.min(100, 100 * tot / quota()) - Math.min(100, 100 * Math.max(0, safe) / quota())) + '%';
  $('hBar').classList.toggle('short', safe < quota());
  if (UI.q.plan) { $('hBar').style.width = '0%'; $('hRisk').style.width = '0%'; $('hBar').classList.remove('short'); }
  $('hFormula').innerHTML = UI.detail === 'war' && UI.war ? warText(UI.war) : paid ? `Quota <b>${fmt(UI.q.quota)}</b> · you made <b>${fmt(G.lastTake)}</b>.` : `Quota this week <b>${fmt(quota())}</b>. Your Cash is counted at night: Base Value × Cut × Street Value.${UI.detail === true && G.phase === 'play' && bossWeek() && !G.bossDone ? (() => { const c = warIfLost(); return `<br><span class="${c.lost < quota() ? 'bad' : 'ok'}">If you lose tonight’s war: <b>${usd(c.lost)}</b>.</span>`; })() : ''}${UI.hr && UI.hr.nb != null ? `<br><span class="bad">Heat may bring a Warrant in ${NBD[UI.hr.nb].name}${UI.hr.raid ? ', and a raid where it reaches ' + RULES.raidAt : ''}.</span>` : ''}`;
  $('hCash').innerHTML = stk(G.cash);
  const ct = control(), a1 = (ct.me * 100).toFixed(1), a2 = ((ct.me + ct.oc) * 100).toFixed(1);
  $('hPie').style.background = `conic-gradient(rgb(${meCol()}) 0 ${a1}%, rgb(${themCol()}) ${a1}% ${a2}%, #4a4f57 ${a2}% 100%)`;  /* Control: your gang's colour, the rival's, grey nobody */
  $('cBox').classList.toggle('warn', ct.oc >= RULES.ocLoseAt - .001 || !!G.ocWarn);
  $('hDetail').hidden = !UI.detail;
  UI.edge = (() => { const t = $('gTop').getBoundingClientRect(), b = $('gBottom').getBoundingClientRect(); return {t: t.height ? t.bottom : 8, b: b.height ? b.top : innerHeight - 60}; })();  /* the map area the bars leave free: threat icons stay inside it */
  // intents
  const ICON = Object.fromEntries(Object.entries(MOVEGLYPH).map(([k, v]) => [k, svg(v)]));
  const tgIs = UI.sel !== null ? (curTg()?.intents || []) : [];
  const ikey = G.week + '|' + G.intents.map(x => x && x.kind).join();
  if (G.phase === 'play' && !G.night && UI.introKey !== ikey && !UI.instant) { UI.introKey = ikey; UI.introDone = -1; UI.introK = null; const ks = G.intents.map((x, k) => x && x.kind !== 'Quiet' ? k : -1).filter(k => k >= 0);
    ks.forEach((k, n) => { setTimeout(() => { if (UI.introKey !== ikey) return; UI.introK = k; SFX.knock(); render(); }, 6200 + n * 2300); setTimeout(() => { if (UI.introKey !== ikey) return; UI.introK = null; UI.introDone = k; render(); }, 6200 + n * 2300 + 1900); }); }  // after the Supplier's text has gone, one at a time
  const shown = k => UI.instant || G.night || UI.introDone >= k || UI.introK === k || UI.introKey !== ikey; UI.intShown = shown;  /* threat icons appear on the map one at a time */
  setHTML($('gIntents'), rvn(G.phase !== 'play' ? '' : G.intents.map((cur, k) => { if (!cur || cur.kind === 'Quiet' || cur.done || !shown(k)) return '';
    const rk = riskOf(cur), who = cur.who === 'OC' ? RV().short : 'Police', big = UI.introK === k;
    return big ? `<button class="banner ${cur.who} intro${cur.cancelled ? ' off' : ''}" data-k="${k}"><span class="bi">${ICON[cur.kind] || ''}</span><span class="bt"><b>${who}${cur.cancelled ? ' · called off' : ''}</b>${intentShort(cur)}${rk ? ` <em class="risk">−${fmt(rk)}</em>` : ''}</span></button>`
      : `<button class="ichip ${cur.who}${cur.cancelled ? ' off' : ''}${tgIs.includes(k) ? ' tg' : ''}${UI.inspect?.intent === k ? ' open' : ''}" data-k="${k}" aria-label="${intentShort(cur)}"><span class="bi">${ICON[cur.kind] || ''}</span>${rk ? `<em class="risk">−${fmt(rk)}</em>` : ''}`; }).join('')))
  // hand
  // the hand stays put between taps (Balatro-style): rebuild only when the cards themselves change, otherwise just update classes
  const h = $('gHand'), hkey = G.phase + '|' + G.hand.join('|') + '|' + Math.round(($('gHand').clientWidth || 0) / 40), reuse = G.phase === 'play' && UI.handKey === hkey && h.children.length === G.hand.length && h.querySelector('.card');
  if (!reuse) h.innerHTML = ''; UI.handKey = hkey;
  const cw = 106 * (UI.cz || 1), nH = G.hand.length; $('gBottom').style.setProperty('--hx', innerHeight < 520 ? Math.max(0, nH - 5) * 30 + (innerWidth < 800 ? 50 : 0) + 'px' : '0px');   // on a phone a fuller hand spreads a little wider, so every name still shows
  const availH = (parseFloat(getComputedStyle($('gHandWrap')).maxWidth) || h.clientWidth || 360) - 26,  /* the hand's widest, so it hugs the corner when it's short */ strip = false, ovH = nH > 1 ? Math.max(0, (nH * cw - availH) / (nH - 1)) : 0; h.classList.toggle('strip', strip);  /* the hand always fans to fit */
  G.hand.forEach((name, k) => {
    const el = reuse ? h.children[k] : document.createElement('button');
    const handTarget = UI.sel !== null && UI.sel !== k && ((CARDS[G.hand[UI.sel]].tgt === 'cost' && CARDS[name].cls === 'cost') || (G.hand[UI.sel] === 'Informant' && CARDS[name].cls === 'move'));
    el.className = 'card' + (CARDS[name].cls === 'cost' ? ' costc' : '') + (UI.sel === k ? ' sel' : '') + (UI.swapMode ? (UI.swapSel.includes(k) ? ' swp' : ' swc') : '') + (UI.flipIn?.includes(k) ? ' flip' : '') + (canPlay(k) || handTarget ? '' : ' off') + (CARDS[name].cls === 'cost' ? ' cost' : '') + (handTarget ? ' tg' : '');
    el.style.zIndex = UI.sel === k ? 50 : k; if (reuse) return;
    { const off = strip ? 0 : k - (nH - 1) / 2; el.style.marginLeft = k ? `${(6 - ovH) / (UI.cz || 1)}px` : "0"; el.style.setProperty('--rot', `${(off * 2.4).toFixed(2)}deg`); el.style.setProperty('--dy', `${(off * off * 1.6).toFixed(1)}px`); const vis = k < nH - 1 ? (cw - ovH) / (UI.cz || 1) : 106; el.classList.toggle('tuck', vis < 88); el.style.setProperty('--vis', Math.max(20, vis - 11).toFixed(0) + 'px'); }   // the part of the card the next one leaves showing
    el.style.setProperty('--tc', cardCol(name)); el.innerHTML = cardHTML(name, '', true); el.onclick = () => { if (UI.noClick) { UI.noClick = false; return; } clickCard(k); }; el.onpointerdown = e => dragStart(e, k, el); el.oncontextmenu = e => e.preventDefault();
    el.onpointerenter = e => { if (e.pointerType === 'mouse' && !UI.drag) { clearTimeout(UI.holdT); UI.holdT = setTimeout(() => holdShow(k), 380); } }; el.onpointerleave = e => { if (e.pointerType === 'mouse') holdHide(); }; h.appendChild(el);
  });
  if (G.phase === 'play') { G.seenCost = G.seenCost || {}; const k = G.hand.findIndex(x => CARDS[x].cls === 'cost' && !G.seenCost[x]); if (k >= 0) { const x = G.hand[k]; G.seenCost[x] = 1; setTimeout(() => anchored(atCard(k), () => toast(`<b class="bad">${x}</b> · cost card. ${CARDS[x].text}${x === 'Paranoia' || x === 'Debt' ? '' : ''} Clean Up removes cost cards.`)), 900); } }
  if (!G.hand.length && G.phase === 'play') { h.innerHTML = '<span class="quiet pad">No cards left. Pass.</span>'; UI.handKey = null; }
  if (G.phase === 'setup') { const cnt = {}; G.deck.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
    h.innerHTML = Object.entries(cnt).map(([x, n], j) => `<div class="card${UI.peek === x ? ' sel' : ''}" style="--tc:${cardCol(x)}" data-peek="${x}" data-j="${j}">${cardHTML(x, '', true)}${n > 1 ? `<span class="cnt">×${n}</span>` : ''}</div>`).join('');
    h.querySelectorAll('[data-peek]').forEach(d => d.onclick = () => { UI.peek = UI.peek === d.dataset.peek ? null : d.dataset.peek; UI.peekIdx = +d.dataset.j; render(); });
    { const n = h.children.length, ov = n > 1 ? Math.max(0, (n * cw - availH) / (n - 1)) : 0; [...h.children].forEach((d, k) => { if (k) d.style.marginLeft = `${(6 - ov) / (UI.cz || 1)}px`; d.style.zIndex = k; }); } }  /* the deck preview fans to fit too */
  const pl = playsLeft();
  $('gPlays').innerHTML = G.phase === 'play' && (G.scoring || G.night) ? '…' : G.phase === 'play' ? (UI.swapMode ? `${svg('swap')}<b>${G.swaps}</b>` : `<span title="Plays left this week">${svg('cards')}<b>${pl}</b></span>${G.hand.length > pl ? `<button class="buyp" id="gBuyPlay" ${G.cash < playCost() ? 'disabled' : ''} title="Buy another play this week">+1 ${stk(playCost())}</button>` : ''}`) : '';
  { const bp = $('gBuyPlay'); if (bp) bp.onclick = e => { e.stopPropagation(); buyPlay(); }; }
  const last = true;
  if (UI.armShort && (G.phase !== 'play' || Math.abs(b.total + G.carry - (UI.armShortT ?? 0)) > .5)) { UI.armShort = null; endArmed = 0; }   // anything played since: the warning is stale
  { const short = UI.armShort === G.week + '|' + G.round; $('gEnd').textContent = short ? 'Short of quota' : endArmed ? 'Tap again' : 'End week'; $('gEnd').classList.toggle('danger', short);
    $('gWarn').hidden = !short || !UI.tips; if (short && UI.tips) $('gWarn').textContent = `${UI.armShortN ? `You can still play ${UI.armShortN}. ` : ''}Tap again to score anyway: the run ends.`; }
  $('gUndo').hidden = !canUndo(); $('gSkip').hidden = !(G.phase === 'play' && G.night && !UI.instant);
  $('gConns').hidden = !G.conns.length;
  $('gConns').innerHTML = G.conns.map(c => {
    return `<button class="cicon" data-c="${c}" aria-label="${CARDS[c].title}">${svg(CONNGLYPH(c))}</button>`; }).join('');
  $('gPlace').disabled = G.phase !== 'play' || !!G.scoring || !!G.night || UI.swapMode || UI.sel === null || !canPlay(UI.sel);
  $('gSwap').innerHTML = `<span class="dk" style="background-image:url(art/backs/${G.gang || 'cartel'}-back.png)"></span><b class="dkn">${UI.swapMode ? (UI.swapSel.length ? `${UI.swapSel.length} ✓` : '✕') : `${svg('swap')}${G.swaps ?? 0}`}</b>`;   // the face-down deck: tap to pick cards to swap, tap again to swap them $('gSwap').classList.toggle('on', !!UI.swapMode); $('gSwapX').hidden = !UI.swapMode || !UI.swapSel.length; UI.flipIn = null; $('gSwap').disabled = G.phase !== 'play' || !G.swaps || G.scoring;
  $('gEnd').disabled = G.phase !== 'play' || G.scoring;
  document.documentElement.style.setProperty('--gtb', Math.round(($('gTop').querySelector('.hud') || $('gTop')).getBoundingClientRect().bottom) + 'px');  // the Supplier's texts line up under the bar
  if (G.phase === 'play' && !G.night && !UI.instant && UI.framedWeek !== G.week) { UI.framedWeek = G.week; setTimeout(() => { if (!UI.camLock) camHome(600); }, 50); }  /* each turn opens on the whole district, beside the hand */
  $('gPhone').classList.toggle('away', !!(UI.pending || UI.inspect));  /* the Boss's text steps aside for the site list and panels in the same corner */
  renderHint(); renderInfo(); renderChooser(); renderCardTip(); renderPeek(); 
  const R = document.documentElement.style; R.setProperty('--gb', $('gBottom').offsetHeight + 'px'); R.setProperty('--gt', $('gTop').offsetHeight + 'px'); R.setProperty('--gs', ([$('gInfo'), $('gChoose')].find(x => !x.hidden)?.offsetHeight || 0) + 'px'); syncInsets(); clearTimeout(UI.settleT); UI.settleT = setTimeout(homeSettle, 120);
  window.CityMap?.redraw?.();
}
const SITEKIND = s => s.kind === 'house' ? (s.a ? 'Apartments' : 'House') : s.kind === 'industrial' ? (s.b === 'industrial' || s.b === 'warehouse' ? 'Industrial' : 'Commercial') : 'Store';
const siteTitle = s => s.kind === 'corner' ? siteLabel(s) : siteStreet(s) || siteLabel(s);   // the street comes first: players look for the ones they know
function siteNote(st) {
  const bits = [siteStreet(st) && st.kind !== 'corner' ? st.n || SITEKIND(st) : ''].filter(Boolean);
  if (st.main) bits.push('main road');
  const tier = Rules.SITE[st.id]?.tier, bonus = RT.siteStreet[tier] || 0;
  if (tier === 'prime') bits.push('prime front'); else if (tier === 'busy') bits.push('busy block');
  if (bonus && (st.kind === 'corner' || st.kind === 'store' || st.kind === 'bar')) bits.push(`Street Value +${bonus}`);
  return bits.join(' · ');
}
function renderChooser() {
  const box = $('gChoose');
  if (!UI.pending) { box.hidden = true; return; }
  if (UI.pending.ops) { const nm = G.hand[UI.pending.k];
    box.innerHTML = `<b>Choose an operation for ${nameOf(nm)} in ${NBD[UI.pending.nb].name}</b>` + UI.pending.ops.map((sid, r) => { const o = G.ops[sid]; if (!o) return '';
      return `<button data-opsel="${sid}"><i>${r + 1}</i><span>${nameOf(o.card)} · Lv${o.lvl}<em>${siteLabel(SITES[sid])}${o.upg.length ? ' · ' + o.upg.join(', ') : ''}</em></span><b>${iconize(UI.opts?.['o' + sid] || '')}</b></button>`; }).join('');
    box.querySelectorAll('[data-opsel]').forEach(b => b.onclick = () => anchored(atSite(+b.dataset.opsel), () => GameTapOp(+b.dataset.opsel)));
    box.hidden = false; return; }
  const name = G.hand[UI.pending.k];
  box.innerHTML = `<b>Choose a site for ${nameOf(name)} in ${NBD[UI.pending.nb].name}</b>` + UI.pending.sites.map((sid, r) => {
    const st = SITES[sid];
    return `<button data-site="${sid}"><i>${r + 1}</i><span>${siteTitle(st)}<em>${siteNote(st)}</em></span><b>${iconize(UI.siteOpts?.[sid] || '')}</b></button>`; }).join('')
    + (UI.pick != null ? `<button data-site="${UI.pick}" class="picked"><i>✓</i><span>${siteTitle(SITES[UI.pick])}<em>${siteNote(SITES[UI.pick])} · tap again to place</em></span><b>${iconize(UI.siteOpts?.[UI.pick] || '')}</b></button>`
       : UI.pending.more.length ? `<p class="more">+${UI.pending.more.length} more · tap a dot on the map</p>` : '');
  box.querySelectorAll('[data-site]').forEach(b => b.onclick = () => anchored(atSite(+b.dataset.site), () => GameTapSite(+b.dataset.site)));
  box.hidden = false;
}
function opSummary(sid) {
  const o = G.ops[sid]; if (!o) return ''; const b = curCalc(), s = SITES[o.site], d = b.det[o.site] || {take: 0, heat: 0}, links = b.links.filter(l => l[0] === o.site || l[1] === o.site).length;
  return `<div class="pk-h">${svg(opGlyph(o.card))}<b>${nameOf(o.card)}</b><i>Lv${o.lvl}</i></div><div class="pk-s">${iconize(`${siteLabel(s)}${s.main ? ' · main rd' : ''} · ${links ? links + ' links' : 'no links'}${d.covered ? ' · escorted' : ''}`)}</div>
    <div class="pk-n">${statRow(opVals(b.B, b.B.bySite[o.site]), true)}</div>
    ${o.upg.length ? `<div class="pk-c">${o.upg.map(u => `<em class="upg">${u}</em>`).join('')}</div>` : ''}`;
}
function renderPeek() {  // bubble pinned to an operation's icon: from a tap, or hover on desktop
  const box = $('gPeek'), sid = UI.inspect?.op ?? UI.hover;
  if (!G || sid == null || !G.ops[sid] || UI.sel !== null || UI.drag) { box.hidden = true; return; }
  const html = opSummary(sid); if (box.dataset.k !== sid + html) { box.innerHTML = html; box.dataset.k = sid + html; }
  box.hidden = false; placePeek();
}
function placePeek() { const box = $('gPeek'); if (box.hidden) return; const sid = UI.inspect?.op ?? UI.hover, p = sid != null ? atSite(sid) : null; if (!p) return;
  anchorBox(box, p.x, p.y - 10); }   /* zoom-aware: on big screens the interface is scaled */
function renderCardTip() {
  const box = $('gCard'); const hk = UI.hold; const name = G && (G.phase === 'setup' ? UI.peek : hk != null ? G.hand[hk] : null);
  if (!name || UI.drag) { box.hidden = true; return; }
  const c = CARDS[name], ok = G.phase !== 'play' || canPlay(hk), hint = '';
  box.innerHTML = `<div class="ct">${cardHTML(name)}</div><div class="cs ${ok ? 'ok' : 'bad'}">${G.phase !== 'play' ? 'Starting card' : ok ? 'Drag onto the map, or tap it then the map' : whyNot(hk)}</div>`;
  box.hidden = false; box.style.setProperty('--tc', cardCol(name)); box.style.top = box.style.bottom = box.style.right = '';
  const el = $('gHand').children[G.phase === 'setup' ? UI.peekIdx : hk]; const r = el ? el.getBoundingClientRect() : null, z = parseFloat(getComputedStyle(box).zoom) || 1, bw = box.getBoundingClientRect().width;
  box.style.left = Math.max(8, Math.min(innerWidth - bw - 8, r ? r.left + r.width / 2 - bw / 2 : 8)) / z + 'px';
  if (box.getBoundingClientRect().top < 6) { box.style.top = 6 / z + 'px'; box.style.bottom = 'auto'; }   // a small screen: never off the top
}
function renderHint() {
  let t = '';
  if (!G) t = '';
  else if (G.phase === 'setup') t = UI.setupPick == null ? 'Tap your starting neighbourhood' : '';
  // in play the map's highlights show where a card can go: no instruction banner
  $('gHint').textContent = rvn(t); $('gHint').hidden = !t; $('gHint').classList.toggle('setup', G?.phase === 'setup'); $('gBottom').hidden = G?.phase === 'setup';   // choosing where to start: no cards yet
}
function renderInfo() {
  const box = $('gInfo'); box.classList.remove('pop'); Object.assign(box.style, {left: '', top: '', right: '', bottom: ''}); renderInfo0(box); if (!box.hidden && !box.querySelector('.x')) box.insertAdjacentHTML('afterbegin', '<button class="x" aria-label="Close">✕</button>');
}
const STAKES = {Push: 'lose: your weakest operation there −1 level', Hit: 'that operation −1 level and its stock', Warrant: 'that operation −1 level', Expand: 'they take the neighbourhood'};
function intentPanel(box, k) {  // a threat in numbers: what, where, your odds, what's at stake, and the cards you hold that answer it
  const it = G.intents[k], who = it.who === 'OC' ? RV().short : 'Police', rk = riskOf(it), nb = it.nb != null ? NBD[it.nb].name : '';
  const odds = it.kind === 'Push' ? `<span class="ch ${holdMargin(it.nb) >= 0 ? 'g' : 'bad'}">${svg('shield')}${holdMargin(it.nb) >= 0 ? 'hold' : 'lose'} ${num(Math.abs(holdMargin(it.nb)))}</span>` : '';
  const ans = G.hand.map((x, j) => { const t = targetsFor(x); return (t.intents || []).includes(k) || (it.nb != null && CARDS[x].cls === 'move' && t.nbs.includes(it.nb)) ? j : -1; }).filter(j => j >= 0);
  box.innerHTML = rvn(`<div class="ih2"><span class="bi ${it.who}">${MOVEGLYPH[it.kind] ? svg(MOVEGLYPH[it.kind]) : ''}</span><b>${who} · ${it.kind}</b>${nb ? `<span class="ch">${nb}</span>` : ''}</div>
    <div class="chips">${odds}<span class="ch bad">${STAKES[it.kind] || intentShort(it)}</span></div>
    ${ans.length ? `<div class="irow">Answer with ${ans.map(j => `<button class="galt ans" data-j="${j}">${G.hand[j]}</button>`).join(' ')}</div>` : '<div class="irow quiet">Nothing in your hand answers this.</div>'}`);
  box.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { UI.inspect = null; clickCard(+b.dataset.j); });
  box.hidden = false; const at = UI.inspectAt; if (at) { box.classList.add('pop'); anchorBox(box, at.x, at.y + 12, true); } }  /* the threat's card opens beside its icon on the map */
function heatSum(i, b, ops) {  // heat in pips, as a sum: carried, cooling, each operation, where it lands
  const st = G.nb[i], cool = coolOf(i), parts = ops.map(o => [nameOf(o.card), pip((b.det[o.site] || {}).heat || 0)]).filter(p => p[1]);
  const stock = Math.round((b.heats[i] || 0) - ops.reduce((a, o) => a + ((b.det[o.site] || {}).heat || 0), 0)); if (stock > 0) parts.push(['stock', stock]);   // unsold units piling up: +1 per 10
  if (!st.heat && !parts.length) return '';
  const pk = heatPeak(i, b); return `<div class="hsum">${svg('flame', 'fl')}<b>${hv(st.heat)}</b>${parts.map(([c, h]) => `<span>+${h} ${c}</span>`).join('')}<b class="to">→ ${hv(pk)} tonight</b>${pk >= RULES.raidAt ? '<span class="bad">raid risk</span>' : heatEnd(i, b) >= RULES.warrantHeat ? '<span class="bad">warrant risk next week</span>' : ''}<span class="cool">then −${cool} → ${hv(heatEnd(i, b))}</span></div>`; }
function statLines(i, st, earns, b) {   // a tapped hood at a glance: its cash this week, attack, defence, and heat as flames (outlined: what tonight adds)
  const mine = st.owner === 'me', oc = st.owner === 'oc', atk = mine ? attack(i) : oc ? ocBase() + ropSum(i) * RULES.rAtk * RV().push : 0, def = mine ? defence(i) : oc ? ocDef(i) : 0;
  const h = Math.round(st.heat), pk = mine ? heatPeak(i, b) : h, fl = Array.from({length: Math.max(h, pk)}, (_, k) => `<i class="${k < h ? 'on' : 'add'}">${svg('flame', 'fl')}</i>`).join('') || '<em>none</em>';
  return `<div class="sl">${mine ? `<div><span>Cash</span><b class="ok">${fmt(earns)}</b></div>` : ''}${mine || oc ? `<div><span>${svg('fist')} Att</span><b>${num(atk)}</b></div><div><span>${svg('shield')} Def</span><b>${num(def)}</b></div>` : ''}<div><span>Heat</span><b class="fls">${fl}</b></div></div>`; }
function renderInfo0(box) {
  box.classList.toggle('start', !!(G && G.phase === 'setup'));   // choosing where to start: a small panel in the corner, the map stays in view
  if (G && G.phase === 'setup') {
    const i = UI.setupPick; if (i == null) { box.hidden = true; return; }
    const grp = startGroup(i), ops = [...new Set(GANG().deck.filter(x => CARDS[x].cls === 'op'))];
    const rows = ops.map(x => { const n = grp.reduce((a, j) => a + BYNB[j].filter(s => eligible(x, s)).length, 0); return `<div class="irow">${nameOf(x)} <b class="${n ? '' : 'bad'}">${n ? n + ' sites' : 'no sites'}</b></div>`; }).join('');
    box.innerHTML = `<div class="ih"><b>Start in ${NBD[i].name}</b><span>You’d run ${grp.map(j => NBD[j].name).join(', ')}</span></div>${rows}<div class="irow">${RV().The} start on the far side of ${DN()}.</div><div class="btns"><button class="gbig" id="gGo">Start here</button></div>`;
    $('gGo').onclick = () => { UI.setupPick = null; UI.setupGrp = null; setupStart(i); UI.fit(i); };
    { const p = screenOf(NBD[i].c[0] / 1000, NBD[i].c[1] / 1000); box.classList.toggle('east', !!p && p.x < innerWidth / 2); }   /* the panel sits on the side away from the hoods you'd run */
    box.hidden = false; return;
  }
  if (G && UI.inspect?.intent != null && G.intents[UI.inspect.intent] && UI.sel === null) return intentPanel(box, UI.inspect.intent);
  if (!G || UI.inspect == null || UI.sel !== null) { box.hidden = true; return; }
  const b = calc(G.badBatch);
  if (UI.inspect.op != null) { box.hidden = true; return; }
  {
    const i = UI.inspect.nb, n = NBD[i], st = G.nb[i], ops = opsIn(i), H = held();
    const earns = ops.reduce((a, o) => a + (b.share[o.site] || 0), 0), addH = b.heats[i] || 0, nextH = heatNext(i, addH);
    const own = st.owner === 'me' ? '<span class="ok">Yours</span>' : st.owner === 'oc' ? `<span class="bad">${RV().short}</span>` : 'Nobody’s';
    const border = st.owner === 'me' && [...adj(i)].some(j => G.nb[j].owner === 'oc'), ocNext = st.owner === 'oc' && H.some(j => adj(j).has(i));
    const hm = Math.min(100, st.heat * 10);
    const dot = st.owner === 'me' ? 'me' : st.owner === 'oc' ? 'oc' : 'free';
    const meter = (v, cls, ticks) => `<span class="mtr ${cls}"><i style="width:${Math.min(100, v * 10)}%"></i>${ticks.map(t => `<u style="left:${t * 10}%"></u>`).join('')}</span>`;
    box.innerHTML = rvn(`<div class="ih2"><i class="own ${dot}"></i><b>${n.name}</b>${st.owner === 'me' ? `<span class="ch" title="Operations">${svg('slots')}${ops.length}/${RULES.opsPerNb}</span>` : st.owner === 'oc' ? `<span class="ch bad">${RV().short}</span>` : ''}</div>
      ${statLines(i, st, earns, b)}
      <div class="chips">

        ${border ? `<span class="ch" title="If ${RV().the} push: your defence ${num(defence(i))} vs their attack ${num(ocAtk(i))}; you hold on a tie">${svg('shield')}${holdMargin(i) >= 0 ? '+' : ''}${num(holdMargin(i))}</span>` : ''}
        ${ocNext ? `<span class="ch" title="A Push here: your attack ${num(attack(i) + RT.moveAtk)} (Push +${RT.moveAtk}) vs their defence ${num(ocDef(i))}; you must beat it">${svg('fist')}${pushMargin(i) > 0 ? '+' : ''}${num(pushMargin(i))}</span>` : ''}
      </div>
      ${ops.length ? `<div class="oplist">${ops.map(o => { const d = b.det[o.site] || {take: 0, heat: 0};
        return `<button class="oprow" data-op="${o.site}">${svg(opGlyph(o.card))}<b>${nameOf(o.card)}</b><i>${o.lvl}</i>${o.upg.length ? `<u class="up" title="${o.upg.join(', ')}">${o.upg.length}</u>` : ''}<span class="g">${(B => { const v = opVals(B, B.bySite[o.site]); return `${i16('cash')}<b>${fmt(v.cash)}</b>${v.mult != null ? `<em>×${num(v.mult)}</em>` : ''}`; })(board())}</span><span class="ht">${svg('flame', 'fl')}${hv(d.heat)}</span></button>`; }).join('')}</div>` : ''}${st.owner === 'oc' ? `<div class="chips rv"><span class="ch bad" title="Their defence here: ${ocDefText(i)}">${svg('shield')}${ocDef(i).toFixed(1)}</span><span class="ch" title="Their spots here">${svg('slots')}${ropsIn(i).length}/${RULES.opsPerNb}</span>${ropsIn(i).map(r => `<span class="ch rsp" title="${rName(r)}">${svg(RKIND[r.kind]?.[1] || 'box')}${r.lvl}</span>`).join('')}</div>` : ''}`);
  }
  box.hidden = false;
}

/* ---------- road graph from the map's own street data: routes and patrols follow real streets ---------- */
/* ---- roads: road graph, routes and patrol cars ---- */
const RD = Rules.RD, route = Rules.route;   // the street graph lives in rules.js: links pair along it in the game and the simulator alike
function buildRoads(M) { const NB = window.__map?.NB(), area = NB ? IDS.flatMap(i => NB[i].polys.map(p => Array.from(p.rings[0], v => Math.round(v * 1000)))) : null; Rules.buildRoads(M.roads, D.sites, area);   // only the streets inside the playable neighbourhoods carry links
  UI.bh = null; window.CityMap?.redraw?.(); }
function nearestNode(x, y, pred) { if (!pred) return Rules.nearestNode(x, y); let b = -1, bd = 1e9; for (let i = 0; i < RD.x.length; i++) { if (!RD.adj[i].length || !pred(i)) continue; const d = (RD.x[i] - x) ** 2 + (RD.y[i] - y) ** 2; if (d < bd) { bd = d; b = i; } } return b; }
const SEGS = new WeakMap();
function along(path, t) {  // point and heading a fraction t along a polyline
  let sl = SEGS.get(path); if (!sl) { const seg = []; let L0 = 0; for (let i = 1; i < path.length; i++) { const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(l); L0 += l; } sl = [seg, L0]; SEGS.set(path, sl); }
  const [seg, L] = sl;
  let d = Math.max(0, Math.min(1, t)) * L; for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) { const f = seg[i] ? d / seg[i] : 0, a = path[i], b = path[i + 1]; return {x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), i, f}; } d -= seg[i]; }
  return {x: path[0][0], y: path[0][1], ang: 0, i: 0, f: 0};
}
// police cars patrolling hot neighbourhoods
const CARS = []; let carT = 0; const NBNODES = {};
function patrol(g, NB, px) {
  if (!RD.ready || !G || G.phase === 'setup') { CARS.length = 0; return; }
  const now = performance.now(), dt = Math.min(.1, (now - (carT || now)) / 1000); carT = now;
  const bh = curCalc(), want = {}; for (const i of held()) { const h = Math.max(G.nb[i].heat, heatPeak(i, bh)); want[i] = Math.min(RULES.heatMax, Math.round(h)); }   // one patrol car per pip of heat, now or where it lands this week
  for (const i of IDS) if (G.nb[i].owner === 'oc') { const h = G.nb[i].heat; want[i] = h >= RULES.rRaidAt ? 2 : h >= 2 ? 1 : 0; if (held().some(k => adj(k).has(i))) want['r' + i] = rFull(i) ? 2 : 1; }  // their crews patrol the border
  for (let c = CARS.length - 1; c >= 0; c--) { const car = CARS[c], key = car.rv ? 'r' + car.nb : car.nb; if ((want[key] || 0) <= 0) CARS.splice(c, 1); else want[key]--; }
  for (const key in want) for (let n = 0; n < want[key]; n++) { const rv = String(key)[0] === 'r', i = rv ? +String(key).slice(1) : +key;
    const nodes = NBNODES[i] || (NBNODES[i] = RD.x.map((x, j) => j).filter(j => RD.adj[j].length && NB[i] && HIT.isPointInPath(NB[i].path, RD.x[j], RD.y[j], 'evenodd')));
    if (!nodes.length) break; const a = nodes[Math.floor(Math.random() * nodes.length)]; CARS.push({nb: i, rv, a, b: (RD.adj[a].find(e => nodes.includes(e[0])) || RD.adj[a][0])[0], t: Math.random(), ph: Math.random() * 6}); }
  for (const car of CARS) {
    const L = Math.hypot(RD.x[car.b] - RD.x[car.a], RD.y[car.b] - RD.y[car.a]) || .01; car.t += dt * .018 / L;
    while (car.t >= 1) { car.t -= 1; const opts = RD.adj[car.b].map(e => e[0]).filter(j => j !== car.a), ins = opts.filter(j => (NBNODES[car.nb] || []).includes(j));
      const pickFrom = ins.length ? ins : [car.a]; car.a = car.b; car.b = pickFrom[Math.floor(Math.random() * pickFrom.length)]; }
    const x = RD.x[car.a] + (RD.x[car.b] - RD.x[car.a]) * car.t, y = RD.y[car.a] + (RD.y[car.b] - RD.y[car.a]) * car.t, hot = Math.max(G.nb[car.nb].heat, heatPeak(car.nb, bh)) >= RULES.warrantHeat, red = hot ? Math.floor(now / 160 + car.ph) % 2 : 0;
    const gr = g.createRadialGradient(x, y, 0, x, y, 14 * px); gr.addColorStop(0, car.rv ? `rgba(${themCol()},.75)` : red ? 'rgba(255,60,60,.9)' : hot ? 'rgba(60,120,255,.9)' : 'rgba(60,120,255,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    const clipP = NB[car.nb]?.path; if (clipP) { g.save(); g.clip(clipP, 'evenodd'); } g.fillStyle = gr; g.beginPath(); g.arc(x, y, 14 * px, 0, 6.3); g.fill(); if (clipP) g.restore(); g.save(); g.translate(x, y); g.scale(1, -1); const drawn = !car.rv && spr(g, 'icons', 'police_car', 0, 0, px); g.restore();   // the pixel patrol car (upright in the map's flipped y)
    if (!drawn) { g.fillStyle = car.rv ? '#ffb3a8' : '#fff'; g.beginPath(); g.arc(x, y, 2.6 * px, 0, 6.3); g.fill(); }
  }
  // watches: shown as a slow blue/red pulse on the neighbourhood (drawn in world())
  for (const i of IDS) if (false && F()?.stakeout?.[i] && NB[i]) {
    const ring = NB[i].polys.reduce((a, p) => p.rings[0].length > a.length ? p.rings[0] : a, NB[i].polys[0].rings[0]), n = ring.length / 2, cx = NBD[i].c[0] / 1000, cy = NBD[i].c[1] / 1000;
    const pts = []; for (let k = 0; k < n; k++) pts.push([cx + (ring[2 * k] - cx) * .82, cy + (ring[2 * k + 1] - cy) * .82]); pts.push(pts[0]);
    g.strokeStyle = 'rgba(75,139,255,.35)'; g.lineWidth = 2 * px; g.setLineDash([6 * px, 6 * px]); g.beginPath(); pts.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.setLineDash([]);
    const p = along(pts, (now / 9000) % 1), gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 13 * px); gr.addColorStop(0, 'rgba(90,150,255,.95)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, 13 * px, 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, 2.6 * px, 0, 6.3); g.fill(); ambient();
  }
  if (CARS.length) ambient();
}
/* ---------- sound: synthesised, no files ---------- */
/* ---- sound: sound effects and music ---- */
const SFX = (() => {
  // three buses the player controls separately: sound effects, ambience (rain, wind, traffic, birds) and music (off for now), all through one peak limiter
  // levels about -14, -7 and 0 dB, so Low, Medium and High are evenly spaced steps (was .35/.7/1: Medium sat only 3 dB under High)
  const LV = [0, .2, .45, 1], LN = ['Off', 'Low', 'Medium', 'High'];
  const MUSIC = false;  // music is off for now: not fetched or decoded, and the menu hides its button. Set true to bring it back.
  let ac = null, master = null, sfxBus = null, musBus = null, ambBus = null, musLP = null, sfxL = 3, musL = 1, ambL = null;
  try { const a = localStorage.getItem('dt_sfx'), b = localStorage.getItem('dt_mus'); if (a !== null) sfxL = +a; if (b !== null) musL = +b; if (localStorage.getItem('dt_mute') === '1' && a === null) sfxL = 0; const c = localStorage.getItem('dt_amb'); if (c !== null) ambL = +c; } catch (e) {}
  // new setting: start where sound effects are, so nothing gets louder or quieter on update, and save it at once,
  // so from then on Ambience is its own setting and no longer follows Sound effects on the next load
  if (ambL === null) { ambL = sfxL; try { localStorage.setItem('dt_amb', ambL); } catch (e) {} }
  const ctx = () => { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); sfxBus = ac.createGain(); musBus = ac.createGain(); sfxBus.gain.value = LV[sfxL]; musBus.gain.value = LV[musL] * .55; master = ac.createDynamicsCompressor(); master.threshold.value = -3; master.knee.value = 2; master.ratio.value = 20; master.attack.value = .003; master.release.value = .25; master.connect(ac.destination);  /* peaks only: below -3 dB nothing changes */ sfxBus.connect(master); ambBus = ac.createGain(); ambBus.gain.value = LV[ambL]; ambBus.connect(master); musLP = ac.createBiquadFilter(); musLP.type = 'lowpass'; musLP.frequency.value = 20000; musLP.Q.value = .4; musBus.connect(musLP); musLP.connect(master); } catch (e) { return null; } } if (ac.state === 'suspended') ac.resume(); return ac; };
  // recorded clips (CC0, Freesound; see audio/CREDITS.csv). Gains even out their loudness.
  // Each sound has a pool; the clips added on Dec 22 are trimmed and loudness-matched to the first clip in their pool, so they share its gain.
  const CLIPS = {pick: [['card_pickup_1', .5], ['card_pickup_2', .5], ['card_pickup_3', .45]], place: [['card_place_1', .55], ['card_place_2', 1], ['card_place_3', .9]],
    shuffle: [['card_shuffle_3', .8], ['card_shuffle_1', .8], ['card_shuffle_2', .8]],
    coins: [['cash_coins_2', 1], ['cash_coins_1', 1], ['cash_coins_3', 1]], register: [['cash_register_1', .9], ['cash_register_2', .9], ['cash_register_3', .9]],
    buzz: [['phone_buzz_2', .7], ['phone_buzz_1', .7], ['phone_buzz_3', .7]], siren: [['siren_chirp_2', .45], ['siren_chirp_1', .45], ['siren_chirp_3', .45]],
    knock: [['door_thump_2', .8], ['door_thump_1', .8], ['door_thump_3', .8]], bang: [['raid_bang_1', 1], ['raid_bang_2', 1]],
    brake: [['car_pull_up_1', .9]], steps: [['footsteps_2', 1], ['footsteps_1', 1], ['footsteps_3', 1]], stamp: [['stamp_2', 1], ['stamp_1', 1], ['stamp_3', 1]],
    paper: [['paper_2', .9], ['paper_1', .9], ['paper_3', .9]], met: [['quota_met_3', .5], ['quota_met_1', .5]], win: [['quota_met_2', .7]], lose: [['fail_1', .55], ['fail_2', .55], ['fail_3', .55]]};
  const BUF = {}, LOOP = MUSIC ? {music: ['music_3', 1, 'mus']} : {}; let loaded = false;
  async function load() { if (loaded) return; loaded = true; const a = ctx(); if (!a) return;
    const names = new Set([...Object.values(CLIPS).flat().map(x => x[0]), ...Object.values(LOOP).map(x => x[0])]);
    const list = [...names], one = async n => { try { const r = await fetch(`audio/${n}.mp3`); if (!r.ok) return; BUF[n] = await a.decodeAudioData(await r.arrayBuffer()); } catch (e) {} };
    for (let i = 0; i < list.length; i += 4) { await Promise.all(list.slice(i, i + 4).map(one)); await new Promise(r => setTimeout(r, 30)); }  // four at a time, a breath between
    loops(); }
  const lastClip = {};
  const play = (key, delay = 0, vol = 1, pan = null) => { const a = ctx(), opts = CLIPS[key]; if (!a || !sfxL || !opts) return false;
    const ok = opts.map((o, i) => i).filter(i => BUF[opts[i][0]]); if (!ok.length) return false;
    let i = ok[Math.floor(Math.random() * ok.length)]; if (ok.length > 1 && i === lastClip[key]) i = ok[(ok.indexOf(i) + 1 + Math.floor(Math.random() * (ok.length - 1))) % ok.length];
    lastClip[key] = i; const [n, g0] = opts[i], b = BUF[n];
    const src = a.createBufferSource(), g = a.createGain(); src.buffer = b; src.playbackRate.value = .95 + Math.random() * .1; g.gain.value = g0 * vol * (.88 + Math.random() * .24);
    let out = g; if (a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = pan ?? (Math.random() * .3 - .15); g.connect(p); out = p; }
    src.connect(g); out.connect(sfxBus); src.start(a.currentTime + delay); return true; };
  const running = {};
  function loops() { const a = ctx(); if (!a) return; for (const k in LOOP) { const [n, g0, bus] = LOOP[k]; if (running[k] || !BUF[n]) continue; const want = k === 'music' ? !!G : true; if (!want) continue;
      const src = a.createBufferSource(), g = a.createGain(); src.buffer = BUF[n]; src.loop = true; g.gain.setValueAtTime(0, a.currentTime); g.gain.linearRampToValueAtTime(g0, a.currentTime + 2.5); src.connect(g).connect(bus === 'mus' ? musBus : bus === 'amb' ? ambBus : sfxBus); src.start(); running[k] = src; } }
  addEventListener('pointerdown', () => { ctx(); load(); }, {once: true});
  // phones suspend audio in the background (iOS reports 'interrupted'): pick it back up when the player returns
  const wake = () => { if (ac && ac.state !== 'running' && ac.state !== 'closed' && !(typeof document !== 'undefined' && document.hidden)) ac.resume().catch(() => {}); };
  if (typeof document !== 'undefined' && document.addEventListener) { document.addEventListener('visibilitychange', wake); addEventListener('pageshow', wake); addEventListener('focus', wake); addEventListener('pointerdown', wake); }
  let muted = false;
  let EXACT = 0; const inTune = fn => { EXACT++; try { fn(); } finally { EXACT--; } };
  const tone = (f, t, d, type = 'sine', v = .12, f2, bus) => { const a = ctx(); if (!a || !sfxL) return;
    if (!EXACT) { const j = 1 + (Math.random() - .5) * .03; f *= j; if (f2) f2 *= j; v *= .9 + Math.random() * .2; if (t > 0) t = Math.max(0, t + (Math.random() - .5) * .016); }
    const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + t;
    o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + .008); g.gain.exponentialRampToValueAtTime(.0008, t0 + d);
    o.connect(g).connect(bus || sfxBus); o.start(t0); o.stop(t0 + d + .02); };
  const noise = (t, d, v, freq, bus, type = 'bandpass', q = 1) => { const a = ctx(); if (!a || !sfxL) return; if (!EXACT) { freq *= .85 + Math.random() * .3; v *= .88 + Math.random() * .24; } const n = a.createBufferSource(), buf = a.createBuffer(1, Math.ceil(a.sampleRate * d), a.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length); n.buffer = buf; const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = a.createGain(); g.gain.value = v;
    n.connect(f).connect(g).connect(bus || sfxBus); n.start(a.currentTime + t); };
  let lastCash = 0, lastTick = 0, warBus = null;
  // ---- taps and placements (audio chat, Dec 23). Taps are short and soft (they happen all the time); quick repeat taps get quieter.
  // Each operation has its own set-down sound, plus a note that rises with the stage: S1 low, S2 middle, S3 high, in the count's key (G).
  let lastTap = 0, tapRun = 0, lastNope = 0;
  const duck = () => { const n = performance.now(), dt = n - lastTap; lastTap = n; tapRun = dt < 160 ? Math.min(tapRun + 1, 6) : 0; return 1 / (1 + .25 * tapRun); };
  const bell = (f, t, d, v) => [1, 2, 2.76, 5.4].forEach((r, k) => tone(f * r, t, d / (1 + k * .7), k ? 'sine' : 'triangle', v / (1 + k * 1.4)));
  const STAGE = {lab: 294, stash: 392, corner: 587, front: 587, seller: 587, crew: 196};   // D4, G4, D5 (and a low G for Crew): a rising G chord S1 -> S3
  return {
    get muted() { return !sfxL; }, set muted(m) { this.setSfx(m ? 0 : 3); },
    get sfxName() { return LN[sfxL]; }, get musName() { return LN[musL]; }, get ambName() { return LN[ambL]; }, get music() { return MUSIC; }, get master() { return master; },
    ctx, get ambBus() { return ambBus; }, get ambOn() { return ambL > 0; },
    setAmb(l) { const was = ambL; ambL = l; try { localStorage.setItem('dt_amb', l); } catch (e) {} if (ambBus) ambBus.gain.setTargetAtTime(LV[l], ac.currentTime, .05); if (!was !== !l) try { RAIN.level(l > 0); } catch (e) {} },
    cycleAmb() { this.setAmb((ambL + 1) % 4); ctx(); try { RAIN.start(); } catch (e) {} return LN[ambL]; },
    setSfx(l) { sfxL = l; try { localStorage.setItem('dt_sfx', l); } catch (e) {} if (sfxBus) sfxBus.gain.setTargetAtTime(LV[l], ac.currentTime, .05); },
    setMus(l) { musL = l; try { localStorage.setItem('dt_mus', l); } catch (e) {} if (musBus) musBus.gain.setTargetAtTime(LV[l] * .55, ac.currentTime, .05); },
    cycleSfx() { this.setSfx((sfxL + 1) % 4); if (sfxL) play('coins') || this.place(); return LN[sfxL]; }, cycleMus() { this.setMus((musL + 1) % 4); loops(); return LN[musL]; },
    loops, stamp() { play('stamp'); play('paper', .15); }, knock() { play('knock'); }, bang() { play('bang') || this.thud(); }, register() { play('register') || this.cash(); },
    note(n) {  // the count's rising run: a soft pentatonic step per site, two octaves then it holds at the top
      const S = [0, 2, 4, 7, 9], k = Math.min(n, 11), f = 392 * Math.pow(2, (12 * Math.floor(k / 5) + S[k % 5]) / 12); inTune(() => { tone(f, 0, .22, 'triangle', .07); tone(f * 2, .01, .12, 'sine', .025); }); },
    chord() { inTune(() => [392, 494, 587, 784].forEach((f, k) => tone(f, k * .03, .7, 'triangle', .05))); },
    cash() { const n = performance.now(); if (n - lastCash < 250) return; lastCash = n; if (play('coins')) return; noise(0, .05, .25, 3000); tone(1568, .02, .12, 'triangle', .1); tone(2093, .09, .35, 'triangle', .1); tone(3136, .09, .25, 'sine', .04); },
    siren() { if (play('siren')) return; for (let k = 0; k < 3; k++) { tone(720, k * .36, .18, 'sawtooth', .035, 960); tone(960, k * .36 + .18, .18, 'sawtooth', .035, 720); } },
    steps() { if (play('steps')) return; for (let k = 0; k < 4; k++) { tone(95, k * .17, .09, 'sine', .22, 55); noise(k * .17, .05, .18, 900); } },
    thud() { tone(70, 0, .25, 'sine', .25, 40); },
    car() { const a = ctx(); if (!a || !sfxL) return; const o = a.createOscillator(), o2 = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(), t0 = a.currentTime;
      o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(48, t0); o.frequency.exponentialRampToValueAtTime(110, t0 + .9); o.frequency.exponentialRampToValueAtTime(70, t0 + 1.6);
      o2.frequency.setValueAtTime(24, t0); o2.frequency.exponentialRampToValueAtTime(55, t0 + .9); f.type = 'lowpass'; f.frequency.value = 420;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.16, t0 + .5); g.gain.exponentialRampToValueAtTime(.001, t0 + 1.7);
      o.connect(f); o2.connect(f); f.connect(g).connect(sfxBus); o.start(t0); o2.start(t0); o.stop(t0 + 1.8); o2.stop(t0 + 1.8); noise(.35, .9, .06, 600); play('brake', 1.05); },
    click() { if (play('pick')) return; tone(1900, 0, .03, 'square', .025); },
    place() { if (play('place')) return; tone(880, 0, .07, 'sine', .09); tone(1320, .06, .14, 'sine', .07); noise(0, .03, .08, 5000); },
    whoosh() { noise(0, .5, .14, 700); tone(55, .32, .5, 'sine', .22, 45); },
    win() { if (!play('win')) this.jingle(); },
    night(on) { const a = ctx(); if (!a || !musLP) return; const t = a.currentTime; musLP.frequency.cancelScheduledValues(t); musLP.frequency.setValueAtTime(musLP.frequency.value, t); musLP.frequency.exponentialRampToValueAtTime(on ? 650 : 20000, t + (on ? 1.4 : .9)); },
    jingle() { if (play('met')) return; inTune(() => { [523, 659, 784, 1046].forEach((f, k) => tone(f, k * .09, .32, 'triangle', .08)); tone(1568, .36, .5, 'sine', .04); }); },
    fail() { if (play('lose')) return; inTune(() => { [392, 330, 262].forEach((f, k) => tone(f, k * .2, .45, 'sawtooth', .04, f * .97)); tone(55, .6, .8, 'sine', .2, 40); }); },
    drone() { tone(65, 0, 1.4, 'sawtooth', .05, 58); tone(98, .05, 1.3, 'triangle', .05, 92); },
    buzz() { if (play('buzz')) return; for (let k = 0; k < 2; k++) tone(180, k * .16, .1, 'square', .04); },
    shuffle() { if (play('shuffle')) return; for (let k = 0; k < 5; k++) noise(k * .035, .04, .12, 2500 + k * 300); },
    tap(kind = 'card') {  // card | off (deselect) | hood (a map tap) | district | item (a shop card or held card) | nope (not allowed)
      if (!ctx() || !sfxL) return; const R = Math.random;
      if (kind === 'nope') { const n = performance.now(); if (n - lastNope < 250) return; lastNope = n; tone(185, 0, .07, 'sine', .13, 150); tone(150, .09, .09, 'sine', .13, 118); noise(0, .05, .05, 400, null, 'lowpass'); noise(.09, .05, .05, 350, null, 'lowpass'); return; }
      const v = duck();
      if (kind === 'card') { play('pick', 0, .55 * v); noise(0, .02, .09 * v, 4200, null, 'bandpass', .9); tone(1650, .004, .025, 'triangle', .045 * v, 1480); }
      else if (kind === 'off') { noise(0, .02, .18 * v, 2600, null, 'bandpass', .9); tone(1050, 0, .04, 'triangle', .12 * v, 860); }
      else if (kind === 'hood') { tone(430 + 40 * R(), 0, .07, 'sine', .1 * v, 300); noise(0, .014, .05 * v, 1700); }
      else if (kind === 'district') { tone(150, 0, .13, 'sine', .22, 88); noise(0, .035, .13, 1100); tone(880, .012, .07, 'triangle', .045); }
      else { tone(1250, 0, .04, 'triangle', .14 * v, 1150); noise(0, .02, .16 * v, 3000); }
    },
    op(kind) {  // a new operation: a set-down thud, its own character, and the stage note
      if (!ctx() || !sfxL) return; const R = Math.random;
      play('place', 0, .7) || (tone(90, 0, .12, 'sine', .18, 55), noise(0, .03, .08, 2500));
      if (kind === 'lab') { bell(2300 + 300 * R(), .03, .28, .045); for (let i = 0; i < 3; i++) { const f = 420 + 260 * R(); tone(f, .09 + i * .055 + .02 * R(), .05, 'sine', .035, f * 1.7); } }   // glass clink, a few bubbles
      else if (kind === 'stash') { tone(95, 0, .24, 'sine', .15, 44); noise(0, .14, .09, 320, null, 'lowpass'); noise(.03, .2, .055, 1500, null, 'bandpass', .6); }   // a heavy bag drops, cloth swish
      else if (kind === 'front') { noise(0, .015, .1, 3200); tone(900, 0, .02, 'square', .025); bell(1318, .05, .65, .055); bell(1760, .17, .55, .045); }   // latch, then the shop door bell
      else if (kind === 'crew') { tone(80, 0, .2, 'sine', .16, 44); noise(0, .045, .12, 650); noise(.05, .32, .06, 480); }   // boot stomp and a low whoosh
      else { noise(0, .022, .2, 2200, null, 'bandpass', .8); tone(250, 0, .05, 'sine', .1, 175); tone(2637, .09, .18, 'triangle', .05); tone(3520, .11, .26, 'sine', .028); }   // corner (and seller): a hand-off slap, a coin flick
      const f = STAGE[kind] || 587; inTune(() => { tone(f, .12, .55, 'triangle', .06); tone(f * 2, .13, .3, 'sine', .02); });
    },
    card(kind) {  // other cards: upg | enh (upgrades), move, hit, conn
      if (!ctx() || !sfxL) return; const R = Math.random;
      if (kind === 'upg' || kind === 'enh') { const big = kind === 'upg';
        if (big) [1, 2.76, 5.4].forEach((r, k) => tone(760 * r, 0, .22 / (1 + k), k ? 'sine' : 'triangle', .07 / (1 + k)));   // a wrench clank
        for (let i = 0; i < (big ? 3 : 4); i++) noise((big ? .06 : 0) + i * .045, .012, .09, 4200);   // ratchet
        inTune(() => (big ? [1175, 1568, 2349] : [1568, 2349]).forEach((f, i) => tone(f, .2 + i * .06, .25, 'sine', .035))); }   // a small sparkle
      else if (kind === 'move') { noise(0, .22, .15, 800 + 300 * R(), null, 'bandpass', .7); tone(300, 0, .2, 'sine', .06, 900); noise(.2, .02, .27, 2500); tone(1800, .2, .03, 'square', .035); }   // whoosh and snap
      else if (kind === 'hit') { noise(0, .25, .08, 500); noise(.22, .02, .2, 2400); tone(140, .22, .1, 'sine', .2, 70); }   // a wind-up and a knuckle snap; the hit's outcome has its own sound
      else if (kind === 'conn') this.buzz();
    },
    shop(kind) {  // buy | reroll | payoff
      if (kind === 'buy') { play('register') || this.cash(); } else if (kind === 'reroll') this.shuffle(); else if (kind === 'payoff') this.cash();
    },
    // the 100-crew tally: a soft tick each time the highlight hops, rising a little as it slows (k: 0 -> 1)
    tick(k = 0) { const a = ctx(); if (!a || !sfxL) return; const n = performance.now(); if (n - lastTick < 35) return; lastTick = n;
      tone(1500 + 700 * k, 0, .025, 'sine', .022 + .012 * k); noise(0, .012, .02, 6000, null, 'highpass'); },
    // turf war, timed to the animation: lines run out (0-42%), clash (42-78%), outcome (78%), the loser falls back.
    // o: {d0, dur, wait} in ms as warFx uses them; who: whose push it is ('me' sounds brighter, a rival's darker); win: the player wins.
    // Stylised percussion and short stings; no voices, nothing themed to a gang. Goes through its own bus so a skip can fade it.
    war(o) { const a = ctx(); if (!a || !sfxL) return; this.stopWar(0);
      const bus = warBus = a.createGain(); bus.gain.value = 1; bus.connect(sfxBus);
      const S = o.d0 / 1000, D = o.dur / 1000, C = S + D * .42, W = o.wait / 1000, E = S + D, mine = o.who === 'me', R = Math.random;
      const kick = (t, f0, f1, v) => { tone(f0, t, .22, 'sine', v, f1, bus); noise(t, .02, v * .5, 2500, bus); };
      const tom = (t, f, v) => { tone(f, t, .17, 'sine', v, f * .62, bus); noise(t, .015, v * .35, 1800, bus); };
      const clap = (t, v) => { for (let k = 0; k < 3; k++) noise(t + k * .011, .03, v, 1400, bus, 'bandpass', .8); noise(t + .03, .14, v * .55, 1300, bus, 'bandpass', .8); };
      const metal = (t, f, v) => { [1, 2.76, 5.4, 8.93].forEach((r, k) => tone(f * r, t, .32 / (1 + k * .6), k ? 'sine' : 'triangle', v / (1 + k), null, bus)); };
      const crash = (t, v) => noise(t, .9, v, 6000, bus, 'highpass', .5);
      // 1 - lines run out: toms speeding up and swelling, light hats when it's your push
      const base = mine ? 150 : 98; let t = S, gap = .26;
      while (t < C - .05) { const k = (t - S) / Math.max(.1, C - S); tom(t, base * (1 + .15 * (R() < .5)), .07 + .13 * k); if (mine && R() < .6) noise(t + gap / 2, .02, .03 + .03 * k, 7500, bus, 'highpass'); t += gap; gap = Math.max(.085, gap * .86); }
      { const sw = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain(), t0 = a.currentTime + S;   // low swell under it
        sw.type = 'sawtooth'; sw.frequency.value = mine ? 55 : 49; lp.type = 'lowpass'; lp.frequency.setValueAtTime(160, t0); lp.frequency.exponentialRampToValueAtTime(650, a.currentTime + C);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.045, a.currentTime + C); g.gain.linearRampToValueAtTime(0, a.currentTime + C + .25);
        sw.connect(lp).connect(g).connect(bus); sw.start(t0); sw.stop(a.currentTime + C + .3); }
      // 2 - clash: a big hit, then an irregular scrap of hits and claps, a metallic accent or two, and a tone that climbs while the tally counts
      kick(C, 150, 40, .32); clap(C, .16); metal(C + .01, mine ? 620 : 520, .05);
      t = C + .16; while (t < W - .12) { const r = R(); if (r < .4) kick(t, 120 + 40 * R(), 45, .16 + .08 * R()); else if (r < .75) clap(t, .08 + .06 * R()); else tom(t, base * (1.3 + .5 * R()), .12);
        if (R() < .13) metal(t + .02, 480 + 300 * R(), .03); t += .12 + R() * .2; }
      { const tn = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain(), t0 = a.currentTime + C, f0 = mine ? 220 : 196;
        tn.type = 'triangle'; tn.frequency.setValueAtTime(f0, t0); tn.frequency.exponentialRampToValueAtTime(f0 * 1.5, a.currentTime + W); lp.type = 'lowpass'; lp.frequency.value = mine ? 2200 : 1300;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.05, a.currentTime + W - .05); g.gain.linearRampToValueAtTime(0, a.currentTime + W + .04);
        tn.connect(lp).connect(g).connect(bus); tn.start(t0); tn.stop(a.currentTime + W + .1); }
      // 3 - outcome: a big hit and a short sting, up if you won, down if you lost
      kick(W, 160, 38, .38); clap(W, .14); crash(W, o.win ? .09 : .06);
      inTune(() => { if (o.win) [523, 659, 784, 1046].forEach((f, k) => { tone(f, W + .06 + k * .07, .34, 'triangle', .075, null, bus); tone(f * 2, W + .06 + k * .07, .2, 'sine', .02, null, bus); });
        else { [659, 523, 440, 330].forEach((f, k) => tone(f, W + .06 + k * .1, .4, 'sawtooth', .03, f * .98, bus)); tone(55, W + .1, .7, 'sine', .22, 38, bus); } });
      // 4 - the loser falls back: hits slowing and fading
      t = W + .45; gap = .13; let v = .11; while (t < E + .4 && v > .02) { tom(t, (o.win ? base * 1.2 : base * .8), v); t += gap; gap *= 1.35; v *= .72; }
    },
    stopWar(fade = .25) { const a = ac; if (!warBus || !a) return; const b = warBus; warBus = null; b.gain.setTargetAtTime(0, a.currentTime, Math.max(.01, fade / 3)); setTimeout(() => { try { b.disconnect(); } catch (e) {} }, fade * 1000 + 600); },
  };
})();
/* ---------- drag a card out of the hand onto the map ---------- */
/* ---- rain + weather director: procedural rain and thunder on the Ambience bus, driven by the night, heat, rivals and police.
   Mornings follow the night: a calm night brings a clear day (birds, wind, traffic from 48_day.js); a hot night leaves drizzle. ---- */
// No audio files. Approved in the "Rain synth test" artifact (patter drops, synth hiss and thunder).
// Safe without audio (the simulator): nothing runs until the first tap, and every entry point checks it's live.
// Uses Math.random only, never the game's rnd(), so balance runs are unchanged.
const RAIN = (() => {
  const R = Math.random, rr = (a, b) => a + R() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // tuning: planning drizzle, night formula, thunder spacing
  const T = {dayLo: .06, dayHi: .24, dayMid: .14, nightBase: .38, nightHeat: .34, nightRival: .22, nightMax: .95,
    storm: .92, stormHold: 6, gap: 3.5, rampIn: 2, settle: 3,
    clearAt: .8, clearSpan: .34,  // night peak at or under .46 (a calm night) -> clear morning; .8 or more (a storm) -> drizzle stays
    winterDay: .38, winterNight: .55, winterNightK: .45,   // winter wind: day level; night = base + K x how rough the night is
    dayWind: .45, dayWindGrey: .35, nightWind: .3, nightTraffic: .15, offAfter: 9,
    // opening storm on the first tap: s = seconds after it starts
    open: {strike: .7, rolls: [[.3, 4.5], [.5, 9], [.68, 14], [.85, 20]], hold: 16, ease: 24, after: .62}};  // after = how stormy it "was", so drizzle lingers on the city screen
  let ac = null, bus = null, ready = false, building = false, eng = null, level = 0, night = false, nightLvl = 0,
    wanderT = 0, surgeT = 0, lastThunder = -9, timers = [], nThunder = 0, buildMs = 0,
    day = null, peak = 0, clear = 1, offT = 0, enabled = true, wint = null, winterOff = 0;

  /* --- texture generation, in small slices so the map never stutters --- */
  function* noiseGen(buf, kind) {  // fills every channel of buf with white/pink/brown noise
    const n = buf.length;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0, last = 0;
      for (let i = 0; i < n; i++) {
        const w = R() * 2 - 1;
        if (kind === 'brown') { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }
        else if (kind === 'pink') { b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965; b2 = .57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * .1848) * .11; }
        else d[i] = w * .5;
        if ((i & 16383) === 0) yield;
      }
      const f = Math.floor(.05 * buf.sampleRate); for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * t + d[n - f + i] * (1 - t); }  // seamless loop
    }
  }
  function* dropGen(buf, perSec, fLo, fHi) {  // pitchless patter: tiny filtered-noise bursts, wrapped so the loop is seamless
    const sr = buf.sampleRate, n = buf.length, L = buf.getChannelData(0), Rt = buf.getChannelData(1), cnt = Math.floor(n / sr * perSec);
    const aHi = 1 - Math.exp(-2 * Math.PI * 500 / sr);
    for (let k = 0; k < cnt; k++) {
      const start = Math.floor(R() * n), pan = R(), gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
      const tau = rr(.0012, .004), len = Math.floor(tau * 6 * sr), att = Math.max(8, Math.round(.0015 * sr)), amp = Math.pow(R(), 2) * .4, aLo = 1 - Math.exp(-2 * Math.PI * rr(fLo, fHi) / sr);
      let lp = 0, hp = 0;
      for (let i = 0; i < len; i++) {
        const env = i < att ? Math.sin(i / att * Math.PI / 2) : Math.exp(-(i - att) / (tau * sr));  // 1.5 ms soft rise: less 'crackle' than a hard click lp += aLo * ((R() * 2 - 1) - lp); hp += aHi * (lp - hp);
        const v = amp * env * (lp - hp), j = (start + i) % n; L[j] += v * gl; Rt[j] += v * gr;
      }
      if ((k & 63) === 0) yield;
    }
  }
  function build(a, done) {  // ~9 MB of textures: stereo where width matters, mono (and half rate for the rumble) where it doesn't
    building = true; const t0b = performance.now(); const sr = a.sampleRate, mk = (sec, ch, rate = sr) => a.createBuffer(ch, Math.floor(sec * rate), rate);
    const B = {pink: mk(7.3, 2), white: mk(5.9, 1), brown: mk(11.1, 1, Math.min(22050, sr)), sparse: mk(6.1, 2), dense: mk(7.7, 2)};
    const jobs = [noiseGen(B.pink, 'pink'), noiseGen(B.white, 'white'), noiseGen(B.brown, 'brown'), dropGen(B.sparse, 110, 900, 3800), dropGen(B.dense, 800, 800, 3500)];  // less treble than v1 (was up to 5 kHz)
    const pump = () => { const t0 = performance.now(); while (jobs.length && performance.now() - t0 < 6) { if (jobs[0].next().done) jobs.shift(); }
      if (jobs.length) setTimeout(pump, 16); else { building = false; buildMs = performance.now() - t0b; done(B); } };
    pump();
  }

  /* --- the engine (same sound as the test page) --- */
  function engine(a, B, dest) {
    const out = a.createGain(), comp = a.createDynamicsCompressor(), lim = a.createDynamicsCompressor();
    comp.threshold.value = -12; comp.ratio.value = 6; comp.attack.value = .01; comp.release.value = .3;
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .002; lim.release.value = .15;
    out.connect(comp).connect(lim).connect(dest);
    const gust = a.createGain(); gust.connect(out);
    const L = {};
    const layer = (name, buf, type, freq, q, hp) => { const g = a.createGain(); g.gain.value = 0; let head = g;
      if (type) { const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q ?? .7; f.connect(g); head = f; L[name + 'F'] = f; }
      if (hp) { const h = a.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp; h.Q.value = .5; h.connect(head); head = h; }
      g.connect(gust); L[name] = {g, head, buf}; };
    layer('wash', B.pink, 'lowpass', 1200, .5, 350); layer('hiss', B.white, 'bandpass', 4200, .6); layer('sparse', B.sparse, 'highpass', 900);
    layer('dense', B.dense, 'highpass', 700); layer('rumble', B.brown, 'lowpass', 180, .7);
    const gainsFor = x => ({wash: .32 + .4 * x, hiss: .03 + .3 * Math.pow(x, 1.5), sparse: .75 * (1 - x) + .15, dense: .75 * Math.pow(x, 1.3), rumble: Math.max(0, (x - .55) / .45) * .6});
    let srcs = [], on = false, x = .15, nextDrop = 0, nextGust = 0, tick = null;
    const set = (v, sec = 1.5) => { x = clamp(v, 0, 1); const t = a.currentTime, tc = Math.max(.01, sec / 3), gv = gainsFor(x);
      for (const k in gv) L[k].g.gain.setTargetAtTime(on ? gv[k] : 0, t, tc);
      L.washF.frequency.setTargetAtTime(700 + 2600 * x, t, tc); L.hissF.frequency.setTargetAtTime(3600 + 1600 * x, t, tc); };
    const lowQ = () => { try { return QUALITY.low; } catch (e) { return false; } };
    const bigDrop = when => { const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), p = !lowQ() && a.createStereoPanner ? a.createStereoPanner() : null;  // Low: 3 nodes, not 4
      s.buffer = B.white; f.type = 'bandpass'; f.frequency.value = rr(300, 1100); f.Q.value = rr(.8, 1.8);
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(rr(.07, .3) * (.5 + x), when + .006); g.gain.exponentialRampToValueAtTime(.0001, when + rr(.04, .09));  // soft tap, not a click
      s.connect(f).connect(g); if (p) { p.pan.value = rr(-.9, .9); g.connect(p).connect(gust); } else g.connect(gust); s.start(when, R() * 5); s.stop(when + .12); };
    const live = T1 => { while (nextDrop < T1) { bigDrop(nextDrop); nextDrop += -Math.log(R() || 1e-9) / (lowQ() ? 1 + 2.5 * x : 1 + 5 * x); }  // up to 6 a second (was 10); Low: up to 3.5
      while (nextGust < T1) { const sp = .15 + .3 * x; gust.gain.setTargetAtTime(rr(1 - sp, 1 + sp * .6), nextGust, rr(.6, 1.5)); nextGust += rr(1.2, 3.5); } };
    return {
      start() { if (on) return; on = true; const t = a.currentTime + .05;
        srcs = ['wash', 'hiss', 'sparse', 'dense', 'rumble'].map(k => { const s = a.createBufferSource(); s.buffer = L[k].buf; s.loop = true; s.connect(L[k].head); s.start(t, R() * L[k].buf.duration); return s; });
        gust.gain.value = 1; nextDrop = nextGust = t; set(x, 2.5); tick = setInterval(() => live(a.currentTime + .4), 100); },
      stop(fade = 1) { if (!on) return; on = false; clearInterval(tick); const t = a.currentTime;
        for (const k of ['wash', 'hiss', 'sparse', 'dense', 'rumble']) L[k].g.gain.setTargetAtTime(0, t, fade / 3);
        const old = srcs; srcs = []; old.forEach(s => s.stop(t + fade * 1.5)); },
      set, get x() { return x; }, get on() { return on; },
      mix(v, sec = 3) { out.gain.setTargetAtTime(v, a.currentTime, Math.max(.01, sec / 3)); },
      strike(when = a.currentTime + .05) {  // the opening's close strike; once a launch, about 12 short-lived nodes. Skips the rain's compressor (the limiter still catches it) so it punches through.
        const burst = (t, d, v, type, f, q) => { const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = B.white;
          fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .003); g.gain.exponentialRampToValueAtTime(.001, t + d);
          s.connect(fl).connect(g).connect(lim); s.start(t, R() * 4); s.stop(t + d + .05); };
        let t = when; for (let k = 0; k < 6; k++) { burst(t, rr(.02, .07), rr(.45, .8), 'highpass', rr(1200, 2600), .6); t += rr(.025, .06); }  // the bolt splitting
        burst(when + .02, .9, .7, 'bandpass', 380, .7);  // body in the mid range, so it is still huge on a phone speaker
        const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(72, when); o.frequency.exponentialRampToValueAtTime(30, when + 1.1);  // the boom
        g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(.9, when + .012); g.gain.exponentialRampToValueAtTime(.001, when + 1.6); o.connect(g).connect(lim); o.start(when); o.stop(when + 1.7);
        this.thunder(.06, when + .05); this.thunder(.25, when + rr(2.2, 3));  // the roll, with a flare-up
      },
      thunder(distance, when = a.currentTime + .05) {
        const near = 1 - distance, dur = rr(5, 9) * (.8 + distance * .5);
        const s = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain(); s.buffer = B.brown;
        lp.type = 'lowpass'; lp.Q.value = .8; lp.frequency.setValueAtTime(300 + 900 * near, when); lp.frequency.exponentialRampToValueAtTime(70 + 60 * near, when + dur);
        g.gain.setValueAtTime(0, when); let t = when + .15 + distance * .6; g.gain.linearRampToValueAtTime(.45 + .45 * near, t);
        while (t < when + dur * .75) { t += rr(.3, 1.1); g.gain.setTargetAtTime(rr(.25, .9) * (.5 + .6 * near), t, rr(.1, .4)); }
        g.gain.setTargetAtTime(0, t, dur * .12); s.connect(lp).connect(g).connect(out); s.start(when, R() * 8); s.stop(when + dur + 2);
        if (near > .45) { const c = a.createBufferSource(), hp = a.createBiquadFilter(), cg = a.createGain(); c.buffer = B.white; hp.type = 'highpass'; hp.frequency.value = 1200;
          cg.gain.setValueAtTime(0, when); cg.gain.linearRampToValueAtTime(.5 * near, when + .005); cg.gain.exponentialRampToValueAtTime(.001, when + .35);
          c.connect(hp).connect(cg).connect(out); c.start(when, R() * 4); c.stop(when + .5); }
      },
    };
  }

  /* --- the weather director --- */
  const live = () => ready && enabled && eng && eng.on;
  const later = (fn, ms) => { const id = setTimeout(() => { timers = timers.filter(x => x !== id); fn(); }, ms); timers.push(id); };
  const cancel = () => { timers.forEach(clearTimeout); timers = []; };
  function nightLevel() {  // a base, plus the hottest neighbourhoods' heat, plus the rival's grip on the district
    try { const hs = held().map(i => G.nb[i].heat).sort((a, b) => b - a).slice(0, 3), heat = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length / 10 : 0;
      const oc = clamp(control().oc / RULES.ocLoseAt, 0, 1);
      return clamp(T.nightBase + T.nightHeat * heat + T.nightRival * oc, T.nightBase, T.nightMax); } catch (e) { return T.nightBase; }
  }
  function wander() {  // planning-phase drizzle drifts a little on its own
    clearTimeout(wanderT); if (!live()) return;
    if (!night && performance.now() > surgeT) eng.set(clamp(level + rr(-.06, .06), T.dayLo, T.dayHi), rr(4, 8));
    wanderT = setTimeout(wander, rr(10000, 30000));
  }
  function rainOn() { clearTimeout(offT); if (!eng.on) { eng.start(); wander(); } }
  const dull = () => { try { return !!window.WinterArt?.on && window.WinterArt.kind === 'overcast'; } catch (e) { return false; } };   // an overcast late season keeps the rain, not the prairie wind
  const winterOn = () => { try { return !!window.WinterArt?.on && !dull(); } catch (e) { return false; } };
  function toWinter(lvl, sec) {  // the winter wind in place of the rain bed; the rain engine stops so it costs nothing
    clearTimeout(winterOff); if (eng.on) { eng.mix(0, 1.5); clearTimeout(offT); offT = setTimeout(() => { if (winterOn() && enabled && eng.on) eng.stop(.2); }, 3000); }
    if (day) day.winter(true); wint.start(); wint.mix(1, sec); wint.set(lvl, sec); }
  function toSummer() { if (day) day.winter(false); if (wint && wint.on) { wint.mix(0, 3); clearTimeout(winterOff); winterOff = setTimeout(() => { if (!winterOn()) wint.stop(.2); }, 4000); } }
  const liveW = () => ready && enabled && !!wint && wint.on;   // live() asks about the rain engine, which is stopped in winter
  function listenArt() { try { window.WinterArt?.listen?.((n, d = {}) => { if (dull()) { if (n === 'dayGust' && !night && live()) { eng.set(T.dayHi, 2); surgeT = performance.now() + (d.len || 9000) - 2500; } return; } if (!liveW()) return;
      if (n === 'dayGust') { if (!night) wint.gust(.38, .2, (d.len || 4200) / 1000 * .9); }
      else if (n === 'snowStart') { wint.mix(1, .8); wint.snow('start', d); } else if (n === 'snowSweep') wint.snow('sweep', d); else if (n === 'snowEnd') wint.snow('end', d); }); } catch (e) {} }
  function morning() {  // clear after a calm night; drizzle lingers after a hot one
    if (winterOn() && wint) { peak = 0; if (day) day.set({wind: 0, traffic: .45, birds: .5}, 6); toWinter(T.winterDay, 6); return; }
    toSummer();
    clear = clamp((T.clearAt - peak) / T.clearSpan, 0, 1);
    const wet = Math.max(dull() ? .45 : 0, clear > .9 ? 0 : 1 - clear);
    if (day) day.set({wind: T.dayWind + T.dayWindGrey * (1 - clear), traffic: 1, birds: Math.pow(clear, 1.5)}, 6);
    if (wet > 0) { rainOn(); eng.mix(.35 + .65 * wet, 6); level = T.dayMid; eng.set(level, T.settle); }
    else if (eng.on) { eng.mix(0, 6); clearTimeout(offT); offT = setTimeout(() => { if (!night && enabled) eng.stop(.2); }, T.offAfter * 1000); }
  }
  function setNight(on) {
    night = on; if (!ready || !enabled) return;
    if (on) {
      rainOn(); eng.mix(1, T.rampIn); nightLvl = nightLevel(); peak = nightLvl; eng.set(nightLvl, T.rampIn);
      if (day) day.set({birds: 0, traffic: T.nightTraffic, wind: T.nightWind}, 3);
      if (winterOn() && wint) { if (day) day.set({birds: 0, traffic: .05, wind: 0}, 2.5); toWinter(T.winterNight + T.winterNightK * nightLvl, 2.5); } else toSummer();
    } else { cancel(); surgeT = 0; morning(); }
  }
  function thunderAt(distance, delayMs, prio) {  // spaced out: a busy night never becomes a drum solo
    if (!live()) return; const a = ac, when = a.currentTime + delayMs / 1000;
    const at = Math.max(when, lastThunder + T.gap); if (at - when > 4 && !prio) return;  // too crowded: skip minor rolls
    lastThunder = at; nThunder++; eng.thunder(distance, at);
  }
  function surge(delayMs) {  // raids always bring a storm, even on a calm night
    later(() => { if (!live()) return; surgeT = performance.now() + T.stormHold * 1000; peak = Math.max(peak, T.storm); eng.set(Math.max(eng.x, T.storm), 1.5);
      later(() => { if (live() && performance.now() >= surgeT - 50) eng.set(night ? nightLvl : level, 4); }, T.stormHold * 1000); }, Math.max(0, delayMs - 1500));
  }
  function opening() {  // every launch: a heavy storm with one close strike and rolls moving away, then back to normal
    const O = T.open, t0 = ac.currentTime + .3;
    surgeT = performance.now() + O.ease * 1000; peak = 1; eng.mix(1, .6); eng.set(.8, 1);  // heavy at once, full storm just after the strike
    later(() => { if (live() && !night) eng.set(1, 2.5); }, (O.strike + .6) * 1000);
    if (day) day.set({birds: 0, traffic: .5, wind: .8}, 1);
    eng.strike(t0 + O.strike); O.rolls.forEach(([d, s]) => eng.thunder(d, t0 + s + rr(-.6, .6))); nThunder += 1 + O.rolls.length;
    lastThunder = t0 + O.rolls[O.rolls.length - 1][1];  // game thunder waits its turn behind the opening's
    later(() => { if (live() && !night) eng.set(.55, 6); }, O.hold * 1000);
    later(() => { surgeT = 0; if (!live() || night) return; peak = O.after; level = T.dayMid; morning(); clearOnPlay(); }, O.ease * 1000);
  }
  function clearOnPlay() {  // drizzle on the city screen; the usual clear first morning once a district is in play
    let inPlay = false; try { inPlay = G && G.phase === 'play'; } catch (e) {}
    if (night || !live()) return; if (!inPlay) return later(clearOnPlay, 1500);
    peak = 0; morning();
  }
  function start() {  // first tap: build the textures in slices, then fade in
    if (ready || building) return;
    try { ac = SFX.ctx(); bus = SFX.ambBus; } catch (e) { return; }
    if (!ac || !bus || !SFX.ambOn) return;
    build(ac, B => {
      eng = engine(ac, B, bus); try { day = makeDay(ac, B, bus); } catch (e) { day = null; }
      try { wint = makeWinter(ac, B, bus); } catch (e) { wint = null; } listenArt();
      ready = true; level = T.dayMid; eng.start(); wander(); if (day) day.start();
      if (night) setNight(true); else if (winterOn() && wint) { eng.set(level, .01); morning(); } else opening();  // a storm to open, then the first morning is clear
    });
  }
  if (typeof addEventListener === 'function') addEventListener('pointerdown', () => setTimeout(start, 50), {once: true});

  return {
    start, night: setNight,
    gust(ms = 0, kind) { if (!liveW() || (typeof QUIET !== 'undefined' && QUIET) || UI.instant) return; const a = {raid: .8, warHit: .62, warrant: .5, war: .42}[kind] ?? .6; wint.gust(.25 + a, (ms - 600) / 1000, 2); },   // peaks as the white wall crosses
    season() { if (ready && enabled) { if (night) setNight(true); else morning(); } },
    level(on) {
      enabled = on; if (!ready) { if (on) start(); return; }
      if (on) { if (day) day.start(); if (night) setNight(true); else { rainOn(); morning(); } }
      else { eng.stop(.5); if (day) day.stop(.5); if (wint) wint.stop(.5); clearTimeout(wanderT); clearTimeout(offT); cancel(); }
    },
    // game events: what happened, and in how many ms its big moment lands
    event(kind, inMs = 0) {
      if (!live() || (typeof QUIET !== 'undefined' && QUIET) || UI.instant) return;
      if (kind === 'raid') { surge(inMs); thunderAt(.12, inMs, true); }
      else if (kind === 'warrant') thunderAt(.5, inMs, true);
      else if (kind === 'war') thunderAt(.88, inMs, false);
      else if (kind === 'warHit') thunderAt(.35, inMs, true);
      else if (kind === 'bolt') thunderAt(.45, inMs, false);   // the title screen's lightning
    },
    skip() { cancel(); if (!live()) return; surgeT = 0; eng.set(night ? nightLvl : level, .8); },
    get debug() { return {ready, building, buildMs: Math.round(buildMs), night, level, nightLvl, x: eng?.x, rainOn: !!eng?.on, peak, clear, day: day?.levels, dayOn: !!day?.on, lastThunder, nThunder, timers: timers.length, winterOn: !!wint?.on, winter: wint?.level}; },
    T,
  };
})();
/* ---- day ambience: wind, distant traffic passing, generic birdsong (all synthesised) ---- */
// Driven by the weather director in 47_rain.js: birds and busy traffic on clear days, sparse traffic at night.
// Reuses the rain's noise textures, so it adds almost no memory. Math.random only, never the game's rnd().
const makeDay = (() => {
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // small outdoor reverb: short, bright early part, quick decay (open street, not a hall)
  function outdoorIR(ctx) {
    const sr = ctx.sampleRate, n = Math.floor(1.1 * sr), buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.exp(-t / .22) * (t < .008 ? 0 : 1); } }
    return buf;
  }

  return function makeDay(ctx, B, destination) {  // B = the rain's noise textures (pink stereo, brown, white), shared to save memory
    const out = ctx.createGain(); out.gain.value = 1; out.connect(destination);
    const verb = ctx.createConvolver(); verb.buffer = outdoorIR(ctx);
    const verbIn = ctx.createGain(); verbIn.gain.value = .35; verbIn.connect(verb);

    const lvl = { wind: 0, traffic: 0, birds: 0 };
    const bus = {};
    for (const k of ["wind", "traffic", "birds"]) { bus[k] = ctx.createGain(); bus[k].gain.value = 0; bus[k].connect(out); }
    const muff = ctx.createBiquadFilter(); muff.type = "lowpass"; muff.frequency.value = 20000; muff.Q.value = .5; bus.traffic.disconnect(); bus.traffic.connect(muff).connect(out);
    let winter = false;  // winter: snow deadens the city (traffic muffled, softer and on slush, a drier echo), and only a few hardy birds
    // the outdoor reverb is skipped on Quality Low (a convolver runs all the time); checked again with each wind gust
    let verbOn = false;
    const lowQ = () => { try { return QUALITY.low; } catch (e) { return false; } };
    const setVerb = on => { if (on === verbOn) return; verbOn = on;
      if (on) { bus.birds.connect(verbIn); bus.traffic.connect(verbIn); verb.connect(out); }
      else { try { bus.birds.disconnect(verbIn); bus.traffic.disconnect(verbIn); verb.disconnect(); } catch (e) {} } };
    setVerb(!lowQ());

    let on = false, timers = [], srcs = [];
    const later = (fn, ms) => { const id = setTimeout(() => { timers = timers.filter(x => x !== id); fn(); }, ms); timers.push(id); };

    /* ---------- wind: filtered noise with gusts and a faint whistle ---------- */
    let wind = null;
    function windStart() {
      const s1 = ctx.createBufferSource(); s1.buffer = B.pink; s1.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 420; bp.Q.value = .7;
      const g1 = ctx.createGain(); g1.gain.value = .5;
      const s2 = ctx.createBufferSource(); s2.buffer = B.brown; s2.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 160;
      const g2 = ctx.createGain(); g2.gain.value = .35;
      const s3 = ctx.createBufferSource(); s3.buffer = B.white; s3.loop = true;
      const wh = ctx.createBiquadFilter(); wh.type = "bandpass"; wh.frequency.value = 900; wh.Q.value = 28;
      const g3 = ctx.createGain(); g3.gain.value = 0;
      const gust = ctx.createGain(); gust.gain.value = .6; gust.connect(bus.wind);
      s1.connect(bp).connect(g1).connect(gust); s2.connect(lp).connect(g2).connect(gust); s3.connect(wh).connect(g3).connect(bus.wind);
      const t = ctx.currentTime; [s1, s2, s3].forEach(s => s.start(t, Math.random() * 4)); srcs.push(s1, s2, s3);
      wind = { bp, gust, wh, g3 };
      windGust();
    }
    function windGust() {  // a slow random walk: swell, lean, settle
      setVerb(!lowQ());  // follows the Quality setting if it changes mid-game
      if (!on || !wind) return;
      const t = ctx.currentTime, s = rnd(.25, 1), tc = rnd(.8, 2.2);
      wind.gust.gain.setTargetAtTime(.25 + .75 * s, t, tc);
      wind.bp.frequency.setTargetAtTime(260 + 520 * s, t, tc);
      wind.wh.frequency.setTargetAtTime(rnd(650, 1250), t, tc * 1.5);
      wind.g3.gain.setTargetAtTime(s > .75 ? rnd(.006, .02) : 0, t, tc);  // whistle only in stronger gusts
      later(windGust, rnd(1800, 5200));
    }

    /* ---------- traffic: a car or truck passing at a distance ---------- */
    function pass(at, forceTruck) {
      const truck = forceTruck ?? Math.random() < .18, dist = rnd(25, 90), speed = rnd(11, 17), dir = Math.random() < .5 ? -1 : 1;
      const range = dist * 3, dur = 2 * range / speed, t0 = at ?? ctx.currentTime + .05, N = Math.ceil(dur * 20);
      const gain = new Float32Array(N), pan = new Float32Array(N), fHiss = new Float32Array(N), fRum = new Float32Array(N);
      const c = 343, base = truck ? 85 : 130;
      for (let i = 0; i < N; i++) {
        const x = (-range + 2 * range * i / (N - 1)) * dir, d = Math.hypot(x, dist), v = -speed * dir * x / d;  // closing speed
        const dop = c / (c - v);                    // pitch rises on approach, falls after
        const near = dist / d;                      // 1 at closest
        const edge = Math.min(1, i / (N * .12), (N - 1 - i) / (N * .12));  // fade in and out at the ends
        gain[i] = Math.pow(near, 2.2) * edge;
        pan[i] = Math.max(-.95, Math.min(.95, x / (d * 1.1)));
        fHiss[i] = (700 + 1500 * near) * dop;       // air dulls far-away tyres
        fRum[i] = base * dop;
      }
      const rum = ctx.createBufferSource(); rum.buffer = B.brown; rum.loop = true;
      const lr = ctx.createBiquadFilter(); lr.type = "lowpass"; lr.Q.value = 1.4;
      const hs = ctx.createBufferSource(); hs.buffer = B.pink; hs.loop = true;
      const bh = ctx.createBiquadFilter(); bh.type = "bandpass"; bh.Q.value = .6;
      const g = ctx.createGain(), p = ctx.createStereoPanner(), mixR = ctx.createGain(), mixH = ctx.createGain();
      mixR.gain.value = truck ? 1.1 : .7; mixH.gain.value = truck ? .45 : .6;
      const peak = (truck ? .95 : .7) * (25 / dist) ** .7 * (winter ? .75 : 1);  // a passing car sits about 12 dB over the wind at its closest
      g.gain.setValueAtTime(0, t0); g.gain.setValueCurveAtTime(gain.map(v => v * peak), t0, dur);
      p.pan.setValueCurveAtTime(pan, t0, dur);
      bh.frequency.setValueCurveAtTime(fHiss, t0, dur); lr.frequency.setValueCurveAtTime(fRum, t0, dur);
      rum.connect(lr).connect(mixR).connect(g); hs.connect(bh).connect(mixH).connect(g); g.connect(p).connect(bus.traffic);
      rum.start(t0, rnd(0, 5)); hs.start(t0, rnd(0, 4)); rum.stop(t0 + dur + .1); hs.stop(t0 + dur + .1);
      if (winter) { const sl = ctx.createBufferSource(); sl.buffer = B.white; sl.loop = true; const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = rnd(1700, 2500); sf.Q.value = .8;
        const sg = ctx.createGain(); sg.gain.value = truck ? .3 : .45; sl.connect(sf).connect(sg).connect(g); sl.start(t0, rnd(0, 4)); sl.stop(t0 + dur + .1); }
    }
    function trafficLoop() {
      if (!on) return;
      if (lvl.traffic > .02 && Math.random() < .3 + .7 * lvl.traffic) pass();
      // busier at a higher level: about one pass every 4 s at 1, one every 25 s near 0
      later(trafficLoop, rnd(.6, 1.4) * (4000 + 21000 * (1 - lvl.traffic)));
    }

    /* ---------- birds: a changing population of generic birds, each with its own voice and repertoire ---------- */
    // Variety comes from: 7 kinds, several song types each, a personal repertoire per bird (tempo, pitch, phrases),
    // small changes every time a song is sung, no back-to-back repeats, answering calls, and birds coming and going.
    function tone(t, freqs, dur, amp, pan, dist, vib = 0, vibRate = 0) {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
      const p = ctx.createStereoPanner(), lp = ctx.createBiquadFilter();
      o.type = 'sine'; o2.type = 'sine';
      o.frequency.setValueCurveAtTime(Float32Array.from(freqs), t, dur);
      o2.frequency.setValueCurveAtTime(Float32Array.from(freqs, f => f * 2), t, dur);  // faint 2nd harmonic for body
      if (vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = vibRate || rnd(28, 55); lg.gain.value = freqs[0] * vib;
        l.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency); l.start(t); l.stop(t + dur + .02); }
      g2.gain.value = .07;
      const a = Math.min(.012, dur / 4);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + a);
      g.gain.setValueAtTime(amp, t + dur - a); g.gain.linearRampToValueAtTime(0, t + dur);
      lp.type = 'lowpass'; lp.frequency.value = 9000 - 5000 * dist;  // farther = duller
      p.pan.value = pan;
      o.connect(g); o2.connect(g2).connect(g); g.connect(lp).connect(p).connect(bus.birds);
      o.start(t); o2.start(t); o.stop(t + dur + .02); o2.stop(t + dur + .02);
    }
    const lin = (a, b, n = 8) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
    const arch = (a, peak, b, n = 10) => Array.from({ length: n }, (_, i) => { const x = i / (n - 1); return x < .5 ? a + (peak - a) * x * 2 : peak + (b - peak) * (x - .5) * 2; });
    const ease = (a, b, n = 10, k = 2) => Array.from({ length: n }, (_, i) => a + (b - a) * Math.pow(i / (n - 1), k));
    const jit = (x, j = .04) => x * rnd(1 - j, 1 + j);
    // one note of a motif: shape + relative pitch + length
    const SHAPES = ['up', 'down', 'arch', 'flat', 'dip'];
    const shaped = (shape, f) => shape === 'up' ? ease(f * .88, f * 1.08, 8, .7) : shape === 'down' ? ease(f * 1.1, f * .86, 8, .7)
      : shape === 'arch' ? arch(f * .92, f * 1.08, f * .95) : shape === 'dip' ? arch(f * 1.05, f * .9, f * 1.04) : lin(f * 1.01, f * .99, 4);
    const motif = () => Array.from({ length: Math.floor(rnd(3, 6)) }, () => ({ shape: pick(SHAPES), rel: rnd(.82, 1.2), d: rnd(.09, .2), gap: rnd(.03, .1) }));
    const KINDS = {
      // clear whistles: "fee-bee", "fee-bee-bee", a long slurred whistle, a rising-then-falling "hey-sweetie"
      whistler: { base: 3700, weight: 1.2, songs: [
        (b, t, f) => { tone(t, lin(jit(f) * 1.02, f), .32 * b.tempo, b.amp, b.pan, b.dist); tone(t + .4 * b.tempo, lin(f * .86, f * .82), .3 * b.tempo, b.amp * .9, b.pan, b.dist); return .72 * b.tempo; },
        (b, t, f) => { let tt = t; [1, .86, .84].forEach((r, i) => { const d = (i ? .18 : .3) * b.tempo; tone(tt, lin(f * r * 1.01, f * r * .99), d, b.amp * (i ? .85 : 1), b.pan, b.dist); tt += d + .07 * b.tempo; }); return tt - t; },
        (b, t, f) => { const d = rnd(.5, .8) * b.tempo; tone(t, ease(f * 1.06, f * .78, 12, 1.6), d, b.amp, b.pan, b.dist, .006); return d; },
        (b, t, f) => { tone(t, ease(f * .8, f * 1.05, 8, .6), .22 * b.tempo, b.amp, b.pan, b.dist); tone(t + .3 * b.tempo, arch(f * 1.02, f * 1.1, f * .85), .35 * b.tempo, b.amp * .9, b.pan, b.dist); return .65 * b.tempo; },
      ] },
      // carolling phrases drawn from the bird's own repertoire, varied a little each time
      caroler: { base: 2700, weight: 1.4, songs: [
        (b, t, f) => { const m = pick(b.motifs); let tt = t; const drop = m.length > 3 && Math.random() < .3 ? Math.floor(rnd(0, m.length)) : -1;
          m.forEach((n, i) => { if (i === drop) return; const d = n.d * b.tempo * rnd(.9, 1.1); tone(tt, shaped(n.shape, jit(f * n.rel, .03)), d, b.amp * rnd(.75, 1), b.pan, b.dist, .015); tt += d + n.gap * b.tempo; });
          return tt - t; },
      ] },
      // trills: steady, speeding up, two-part, and a falling "bouncing ball"
      triller: { base: 5200, weight: 1, songs: [
        (b, t, f) => { const n = Math.floor(rnd(10, 18)), r = rnd(14, 20) / b.tempo; for (let i = 0; i < n; i++) tone(t + i / r, lin(f, f * .78, 4), .032, b.amp * (.6 + .4 * Math.sin(Math.PI * i / n)), b.pan, b.dist); return n / r; },
        (b, t, f) => { let tt = t, gap = .11 * b.tempo; const n = Math.floor(rnd(12, 20)); for (let i = 0; i < n; i++) { tone(tt, lin(f * 1.02, f * .8, 4), .03, b.amp * (.5 + .5 * i / n), b.pan, b.dist); tt += gap; gap = Math.max(.035, gap * .9); } return tt - t; },
        (b, t, f) => { const r = rnd(15, 19) / b.tempo, n1 = Math.floor(rnd(6, 10)), n2 = Math.floor(rnd(5, 9)), f2 = f * rnd(.72, .82);
          for (let i = 0; i < n1; i++) tone(t + i / r, lin(f, f * .8, 4), .03, b.amp * .8, b.pan, b.dist);
          for (let i = 0; i < n2; i++) tone(t + (n1 + 1 + i) / (r * .8), lin(f2 * 1.05, f2 * .85, 4), .045, b.amp, b.pan, b.dist); return (n1 + 1) / r + n2 / (r * .8); },
        (b, t, f) => { let tt = t, gap = .2 * b.tempo, ff = f * .95; const n = Math.floor(rnd(7, 11)); for (let i = 0; i < n; i++) { tone(tt, arch(ff, ff * 1.06, ff * .97, 6), .04, b.amp * (1 - i / n * .5), b.pan, b.dist); tt += gap; gap *= .82; ff *= .985; } return tt - t; },
      ] },
      // cheeps: a few chirps, doubled chirps, quick chatter
      chirper: { base: 3200, weight: 1.2, songs: [
        (b, t, f) => { const n = Math.floor(rnd(2, 6)); let tt = t; for (let i = 0; i < n; i++) { const ff = jit(f, .08); tone(tt, arch(ff, ff * 1.25, ff * 1.05, 6), .075, b.amp, b.pan, b.dist); tt += rnd(.15, .45) * b.tempo; } return tt - t; },
        (b, t, f) => { const n = Math.floor(rnd(2, 4)); let tt = t; for (let i = 0; i < n; i++) { const ff = jit(f, .06); tone(tt, arch(ff, ff * 1.2, ff, 6), .06, b.amp, b.pan, b.dist); tone(tt + .09, arch(ff * .95, ff * 1.15, ff * .9, 6), .06, b.amp * .85, b.pan, b.dist); tt += rnd(.35, .6) * b.tempo; } return tt - t; },
        (b, t, f) => { const n = Math.floor(rnd(6, 12)); let tt = t; for (let i = 0; i < n; i++) { const ff = f * rnd(.85, 1.25); tone(tt, pick([arch(ff, ff * 1.2, ff), lin(ff * 1.1, ff * .9, 4)]), rnd(.03, .06), b.amp * rnd(.6, 1), b.pan, b.dist); tt += rnd(.05, .12) * b.tempo; } return tt - t; },
      ] },
      // a rising series of buzzy notes with a bright last note
      warbler: { base: 4200, weight: .8, songs: [
        (b, t, f) => { const n = Math.floor(rnd(4, 7)); let tt = t; for (let i = 0; i < n; i++) { const ff = f * (.8 + .06 * i); tone(tt, lin(ff, ff * 1.03, 4), .09 * b.tempo, b.amp * .8, b.pan, b.dist, .05, rnd(110, 170)); tt += .13 * b.tempo; }
          tone(tt, ease(f * 1.1, f * 1.3, 8, .8), .12 * b.tempo, b.amp, b.pan, b.dist); return tt - t + .12 * b.tempo; },
        (b, t, f) => { const n = Math.floor(rnd(3, 5)); let tt = t; for (let i = 0; i < n; i++) { tone(tt, lin(f * .9, f * .92, 4), .16 * b.tempo, b.amp * .8, b.pan, b.dist, .06, rnd(100, 150)); tt += .22 * b.tempo; } return tt - t; },
      ] },
      // soft low cooing, like a dove: "hoo-HOO-hoo, hoo, hoo"
      cooer: { base: 620, weight: .7, songs: [
        (b, t, f) => { const pat = [[.9, .25], [1.12, .45], [.95, .35], [0, .35], [.92, .3], [.9, .3]]; let tt = t;
          for (const [r, d] of pat) { if (r) tone(tt, arch(f * r * .97, f * r * 1.03, f * r * .9, 8), d * b.tempo, b.amp * 1.4, b.pan, b.dist, .01, 6); tt += (d + .08) * b.tempo; } return tt - t; },
        (b, t, f) => { tone(t, arch(f * .95, f * 1.08, f * .9, 8), .45 * b.tempo, b.amp * 1.3, b.pan, b.dist, .01, 6); tone(t + .6 * b.tempo, arch(f * .9, f, f * .85, 8), .4 * b.tempo, b.amp * 1.1, b.pan, b.dist, .01, 6); return 1 * b.tempo; },
      ] },
      // repeated down-slurred whistles ("pew pew pew"), or up-slurs ("wheet wheet")
      slurrer: { base: 3400, weight: 1, songs: [
        (b, t, f) => { const n = Math.floor(rnd(3, 7)); let tt = t; for (let i = 0; i < n; i++) { tone(tt, ease(f * 1.25, f * .62, 10, .5), .16 * b.tempo, b.amp, b.pan, b.dist); tt += .26 * b.tempo; } return tt - t; },
        (b, t, f) => { const n = Math.floor(rnd(2, 5)); let tt = t; for (let i = 0; i < n; i++) { tone(tt, ease(f * .7, f * 1.15, 10, 1.6), .2 * b.tempo, b.amp, b.pan, b.dist); tt += .34 * b.tempo; } return tt - t; },
        (b, t, f) => { let tt = t; for (let i = 0; i < 2; i++) { tone(tt, ease(f * 1.2, f * .7, 10, .5), .2 * b.tempo, b.amp, b.pan, b.dist); tt += .3 * b.tempo; }
          const n = Math.floor(rnd(4, 8)); for (let i = 0; i < n; i++) { tone(tt, ease(f * 1.1, f * .8, 6, .6), .07 * b.tempo, b.amp * .85, b.pan, b.dist); tt += .1 * b.tempo; } return tt - t; },
      ] },
    };
    // winter: only a few hardy birds. Chickadees ("fee-bee", "chick-a-dee-dee-dee") and now and then a raven's croak
    function croak(t, f, dur, amp, pan, dist) {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
      o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(f * 1.08, t); o.frequency.exponentialRampToValueAtTime(f * .82, t + dur); o2.frequency.setValueAtTime(f * 1.09 * 1.01, t); o2.frequency.exponentialRampToValueAtTime(f * .83, t + dur);
      bp.type = 'bandpass'; bp.frequency.value = 900 - 400 * dist; bp.Q.value = 1.6; p.pan.value = pan;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + .025); g.gain.setTargetAtTime(amp * .7, t + .05, .05); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(bp); o2.connect(bp); bp.connect(g).connect(p).connect(bus.birds); o.start(t); o2.start(t); o.stop(t + dur + .02); o2.stop(t + dur + .02);
    }
    Object.assign(KINDS, {
      chickadee: { base: 3900, weight: 0, winter: 1.6, songs: [
        (b, t, f) => { tone(t, lin(f * 1.01, f * .99, 4), .3 * b.tempo, b.amp, b.pan, b.dist); tone(t + .38 * b.tempo, lin(f * .83, f * .81, 4), .32 * b.tempo, b.amp * .85, b.pan, b.dist); return .7 * b.tempo; },
        (b, t, f) => { let tt = t; tone(tt, ease(f * 1.5, f * 1.75, 6, .7), .05, b.amp * .8, b.pan, b.dist); tt += .08; tone(tt, lin(f * 1.3, f * 1.25, 4), .04, b.amp * .7, b.pan, b.dist); tt += .08;
          const n = Math.floor(rnd(2, 6)); for (let i = 0; i < n; i++) { tone(tt, lin(f * .96, f * .94, 4), .13, b.amp * .75, b.pan, b.dist, .05, 55); tt += .19; } return tt - t; },
      ] },
      raven: { base: 430, weight: 0, winter: .45, songs: [
        (b, t, f) => { const n = Math.floor(rnd(1, 4)); let tt = t; for (let i = 0; i < n; i++) { croak(tt, jit(f, .06), rnd(.22, .34), b.amp * .7, b.pan, b.dist); tt += rnd(.4, .6); } return tt - t; },
      ] },
    });
    let birds = [], turnT = 0;
    function newBird(kind) {
      const k = kind || (() => { const ks = Object.keys(KINDS), w = ks.map(x => winter ? KINDS[x].winter || 0 : KINDS[x].weight), s = w.reduce((a, b) => a + b, 0); let r = Math.random() * s;
        for (let i = 0; i < ks.length; i++) { r -= w[i]; if (r <= 0) return ks[i]; } return ks[0]; })();
      const dist = rnd(.15, .9);
      return { kind: k, pitch: rnd(.88, 1.12), tempo: rnd(.85, 1.15), dist, pan: rnd(-.9, .9), amp: .05 * (1.2 - dist), alive: true, last: -1,
        motifs: Array.from({ length: Math.floor(rnd(3, 6)) }, motif) };
    }
    function sing(b, t) {  // one song, never the same song type twice in a row when there's a choice
      const songs = KINDS[b.kind].songs; let i = Math.floor(Math.random() * songs.length);
      if (songs.length > 1 && i === b.last) i = (i + 1 + Math.floor(Math.random() * (songs.length - 1))) % songs.length;
      b.last = i; return songs[i](b, t, KINDS[b.kind].base * b.pitch * rnd(.97, 1.03));
    }
    function birdLoop(b) {
      if (!on || !b.alive) return;
      if (lvl.birds > .03) {  // a bout of songs, then a rest; fewer and shorter bouts when the level is low
        const songs = Math.max(1, Math.round(rnd(1, 5) * lvl.birds));
        let t = ctx.currentTime + .1;
        for (let i = 0; i < songs; i++) { const len = sing(b, t); t += len + rnd(1.2, 3.5) * (b.kind === 'caroler' ? 1 : 1.6); }
        // sometimes another bird answers
        if (Math.random() < .2) { const o = pick(birds.filter(x => x !== b && x.alive)); if (o) later(() => { if (on && o.alive && lvl.birds > .03) sing(o, ctx.currentTime + .05); }, (t - ctx.currentTime) * 1000 + rnd(300, 1500)); }
        later(() => birdLoop(b), (t - ctx.currentTime) * 1000 + rnd(6000, 22000) / Math.max(.3, lvl.birds) * (winter ? 2.4 : 1));
      } else later(() => birdLoop(b), rnd(4000, 9000));
    }
    function addBird(delay) { const b = newBird(); birds.push(b); later(() => birdLoop(b), delay); return b; }
    function makeBirds() {  // a fresh mix: 4-6 birds, staggered so mornings don't open with a flurry
      birds.forEach(b => b.alive = false); birds = [];
      const n = winter ? Math.floor(rnd(2, 4)) : Math.floor(rnd(4, 7)); for (let i = 0; i < n; i++) addBird(rnd(800, 4000) + i * rnd(2000, 3500));
    }
    function turnover() {  // now and then a bird leaves and a new one arrives
      if (!on) return;
      if (lvl.birds > .03 && birds.length) { const gone = pick(birds); gone.alive = false; birds = birds.filter(x => x !== gone); addBird(rnd(2000, 8000)); }
      turnT = later(turnover, rnd(60000, 150000));
    }

    return {
      start() {
        if (on) return; on = true; windStart();
        later(trafficLoop, rnd(500, 2500));
        makeBirds(); later(turnover, rnd(60000, 150000));
      },
      stop(fade = 1) {
        if (!on) return; on = false; timers.forEach(clearTimeout); timers = [];
        const t = ctx.currentTime; for (const k in bus) bus[k].gain.setTargetAtTime(0, t, fade / 3);
        const old = srcs; srcs = []; old.forEach(s => s.stop(t + fade * 2)); wind = null;
      },
      // levels 0..1 for each layer, faded over `sec`
      set(levels, sec = 3) {
        const t = ctx.currentTime, tc = Math.max(.01, sec / 3);
        if (on && levels.birds > .03 && lvl.birds <= .03) makeBirds();  // a new morning with birds: a new mix of birds
        for (const k in levels) { lvl[k] = Math.max(0, Math.min(1, levels[k]));
          const gain = k === "birds" ? (lvl[k] > 0 ? 1 : 0) : lvl[k];  // birds: level sets how often they sing, not loudness
          bus[k].gain.setTargetAtTime(gain * (k === "wind" ? .9 : 1), t, tc); }
      },
      winter(w) { w = !!w; if (w === winter) return; winter = w; const t = ctx.currentTime;
        muff.frequency.setTargetAtTime(w ? 2200 : 20000, t, 1); verbIn.gain.setTargetAtTime(w ? .15 : .35, t, 1); if (on && lvl.birds > .03) makeBirds(); },
      get levels() { return { ...lvl }; }, get on() { return on; }, get birds() { return birds.map(b => b.kind); },
    };
  };
})();
/* ---- winter wind (audio chat): a harsh prairie wind for winter, in place of the rain ---- */
// Layers: roar (low rush), rush (mid), buffet (deep thumps under strong gusts), blowing snow (a soft, grainy hiss) and a howl that only comes in on strong gusts.
// It follows the wind curve the snow is drawn with (WinterArt.wind), so a swell you hear is the snow speeding up. Gusts sweep left to right, like the snow.
// Reuses the rain's noise textures (no new memory). Quality Low: one howl voice. Math.random only, never the game's rnd().
const makeWinter = (() => {
  const R = Math.random, rr = (a, b) => a + R() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lowQ = () => { try { return QUALITY.low; } catch (e) { return false; } };
  const curve = t => { try { const W = window.WinterArt; if (W && W.wind) return W.wind(t); } catch (e) {} return 1 + .34 * Math.sin(t * .71) + .24 * Math.sin(t * 1.93 + 1); };  // the snow's formula
  const K = {roar: .55, rush: .32, buffet: .7, hiss: .2, howl: 4, harsh: 1};  // layer gains; harsh = how much the howl comes in
  return function makeWinter(a, B, dest) {
    const out = a.createGain(); out.gain.value = 0;
    const comp = a.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 6; comp.ratio.value = 4; comp.attack.value = .02; comp.release.value = .35;
    out.connect(comp).connect(dest);
    const sweep = a.createStereoPanner ? a.createStereoPanner() : null, grp = a.createGain(); if (sweep) grp.connect(sweep).connect(out); else grp.connect(out);
    let on = false, srcs = [], tick = 0, N = null, base = 0, baseT = 1, cur = 0, jit = 0, gusts = [], snow = null, howlNext = 0, s = 0;
    const filt = (type, f, q) => { const x = a.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const gain = (v, dst) => { const g = a.createGain(); g.gain.value = v; g.connect(dst); return g; };
    const loop = (buf, dst) => { const x = a.createBufferSource(); x.buffer = buf; x.loop = true; x.connect(dst); srcs.push(x); return x; };
    function build() {
      const fR = filt('bandpass', 400, .8), fU = filt('bandpass', 1100, 1.2), fL = filt('lowpass', 110, .7), fH = filt('highpass', 3200, .5);
      const gR = gain(0, grp), gU = gain(0, grp), gL = gain(0, out), gH = gain(0, grp); fR.connect(gR); fU.connect(gU); fL.connect(gL); fH.connect(gH);
      const voices = [];
      for (let i = 0; i < (lowQ() ? 1 : 2); i++) { let dst = out; if (a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = i ? .4 : -.3; p.connect(out); dst = p; }
        const f = filt('bandpass', 500, 28), g = gain(0, dst); f.connect(g); voices.push({f, g}); }
      N = {gR, fR, gU, fU, gL, fL, gH, fH, voices};
      const t = a.currentTime + .05;
      [loop(B.pink, fR), loop(B.pink, fU), loop(B.brown, fL), loop(B.white, fH), ...voices.map(v => loop(B.white, v.f))].forEach(x => x.start(t, R() * Math.max(1, x.buffer.duration - 1)));
    }
    function update() {
      if (!N) return; const t = a.currentTime, now = performance.now() / 1000;
      cur += (base - cur) * Math.min(1, .12 / Math.max(.05, baseT / 3));   // drift toward the level the director asked for
      jit = clamp(jit * .96 + rr(-.035, .035), -.12, .12);                  // a little restlessness of its own
      const n = clamp((curve(now + .1) - .42) / 1.16, 0, 1);               // 0..1: what the snow is doing right now
      let g = 0, pan = null;
      gusts = gusts.filter(x => t < x.t0 + x.len + .5);
      for (const x of gusts) { const f = (t - x.t0) / x.len; if (f < 0 || f > 1) continue;
        const e = f < .25 ? Math.sin(f / .25 * Math.PI / 2) : Math.pow(Math.cos((f - .25) / .75 * Math.PI / 2), 1.4); if (x.a * e > g) { g = x.a * e; pan = -.8 + 1.6 * f; } }
      if (snow) { const el = t - snow.t; let v = 0;   // the first snow: builds, roars across with the wall, settles; a tap fades it
        if (snow.ph === 'rise') v = .85 * Math.min(1, el / snow.rise);
        else if (snow.ph === 'sweep') { if (el < snow.sweep) { v = .85 + .4 * Math.sin(Math.min(1, el / .6) * Math.PI / 2); pan = -.85 + 1.7 * el / snow.sweep; }
          else { const k = snow.settle ? (el - snow.sweep) / snow.settle : 1; v = 1.25 * Math.pow(Math.max(0, 1 - k), 1.3); if (k >= 1) snow = null; } }
        else { v = snow.v * Math.max(0, 1 - el / .6); if (el > .6) snow = null; }
        if (snow) snow.v = v; g = Math.max(g, v); }
      s = clamp(cur * (.5 + .7 * n) + jit * cur + g * (1 - .35 * cur), 0, 1.35);
      const T = (p, v, c = .2) => p.setTargetAtTime(v, t, c), m = Math.min(1, s);
      T(N.gR.gain, K.roar * (.2 + .8 * m)); T(N.fR.frequency, 200 + 520 * s);
      T(N.gU.gain, K.rush * Math.pow(Math.min(1.2, s), 1.4)); T(N.fU.frequency, 750 + 900 * s);
      T(N.gL.gain, K.buffet * Math.pow(Math.max(0, s - .45), 1.2), .12);
      T(N.gH.gain, K.hiss * Math.pow(s, 1.6)); T(N.fH.frequency, 2600 + 2600 * m);
      if (t >= howlNext) { howlNext = t + rr(1.4, 3.8); const f0 = 360 + 420 * Math.min(1.2, s) + rr(-50, 50); N.voices.forEach((v, i) => T(v.f.frequency, f0 * (i ? rr(1.32, 1.5) : 1), rr(.8, 1.6))); }
      const hv = K.harsh * Math.max(0, s - .5); N.voices.forEach((v, i) => T(v.g.gain, K.howl * hv * (i ? .6 : 1), .35));
      if (sweep) T(sweep.pan, pan ?? .25 * Math.sin(now * .13), pan == null ? 1.5 : .08);
    }
    return {
      start() { if (on) return; on = true; if (!N) build(); update(); tick = setInterval(update, 120); },
      stop(fade = 1) { if (!on) return; on = false; clearInterval(tick); const t = a.currentTime; out.gain.setTargetAtTime(0, t, fade / 3); const old = srcs; srcs = []; N = null; gusts = []; snow = null; old.forEach(x => x.stop(t + fade * 2)); },
      set(v, sec = 3) { base = clamp(v, 0, 1); baseT = sec; },
      mix(v, sec = 3) { out.gain.setTargetAtTime(v, a.currentTime, Math.max(.01, sec / 3)); },
      gust(strength, inSec = 0, len = 1.8) { if (on) gusts.push({t0: a.currentTime + Math.max(0, inSec), a: strength, len}); },
      snow(phase, d = {}) { if (!on) return; const t = a.currentTime;
        if (phase === 'start') snow = {ph: 'rise', t, rise: (d.rise || 900) / 1000, v: 0};
        else if (phase === 'sweep') snow = {ph: 'sweep', t, sweep: (d.sweep || 2700) / 1000, settle: (d.settle ?? 1500) / 1000, v: snow ? snow.v : .85};
        else if (phase === 'end' && snow && d.skipped) snow = {ph: 'out', t, v: snow.v}; },
      get on() { return on; }, get level() { return {base, cur: +cur.toFixed(2), s: +s.toFixed(2), gusts: gusts.length, snow: snow ? snow.ph : null}; },
    };
  };
})();
/* ---- input: touch, drag, card and map taps ---- */
function worldAt(px, py) {  // screen px → world km, using the map's camera and our insets
  const M = window.__map; if (!M) return null; const [t, b] = (lastIns || '0,0').split(',').map(Number);
  const l = insL(); return {x: M.V.x + (px - l - (innerWidth - l) / 2) / M.V.s, y: M.V.y - (py - (t + (innerHeight - t - b) / 2)) / M.V.s};
}
const HIT = document.createElement('canvas').getContext('2d');
function nbAtScreen(px, py) { const w = worldAt(px, py), NB = window.__map?.NB(); if (!w || !NB) return null; for (const i of IDS) if (NB[i] && HIT.isPointInPath(NB[i].path, w.x, w.y, 'evenodd')) return i; return -1; }
function holdShow(k) { if (UI.hold === k) return; UI.hold = k; renderCardTip(); try { localStorage.setItem('dt_held', '1'); } catch (_) {} }
function holdHide() { clearTimeout(UI.holdT); if (UI.hold == null) return; UI.hold = null; renderCardTip(); }
function dragStart(e, k, el) {
  if (!G || G.phase !== 'play' || G.scoring || (e.pointerType === 'mouse' && e.button)) return;
  try { el.releasePointerCapture(e.pointerId); } catch (_) {}  // touch captures to the card, which is rebuilt mid-drag; release so moves reach the window
  const x0 = e.clientX, y0 = e.clientY; let on = false, ghost = null, held = false;
  clearTimeout(UI.holdT); UI.holdT = setTimeout(() => { held = true; holdShow(k); SFX.tap('item'); }, 260);
  const move = ev => {
    if (ev.pointerId !== e.pointerId) return;
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!on) {
      if (Math.hypot(dx, dy) > 8) clearTimeout(UI.holdT);
      if (dy < -12 && Math.abs(dy) > Math.abs(dx) * .9) { holdHide(); held = false; if (!canPlay(k)) { anchored(atCard(k), () => tip(whyNot(k))); up(); return; } on = true; UI.drag = true; if (UI.sel !== k) { UI.sel = k; UI.inspect = null; UI.pending = null; computeOpts(); }
        ghost = el.cloneNode(true); ghost.className = 'card ghost'; ghost.style.cssText = `--tc:${el.style.getPropertyValue('--tc')}`; document.body.appendChild(ghost); render(); } else if (Math.abs(dx) > 14) { if (!held) { up(); return; } holdHide(); on = true; UI.drag = true; ghost = el.cloneNode(true); ghost.className = 'card ghost'; ghost.style.cssText = `--tc:${el.style.getPropertyValue('--tc')}`; document.body.appendChild(ghost); } else return; }  // held, then sideways: reorder the hand
    ev.preventDefault(); ghost.style.left = ev.clientX - 50 + 'px'; ghost.style.top = ev.clientY - 110 + 'px';
    const over = ev.clientY < $('gBottom').getBoundingClientRect().top; ghost.classList.toggle('far', !over); const under = document.elementFromPoint(ev.clientX, ev.clientY); document.querySelectorAll('.banner.drop').forEach(b => b.classList.remove('drop')); under?.closest?.('.banner[data-k]')?.classList.add('drop');
    UI.dragNb = over ? nbAtScreen(ev.clientX, ev.clientY) : null; window.CityMap?.redraw?.();
  };
  const up = ev => {
    if (ev && ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); clearTimeout(UI.holdT);
    if (held && !on) { holdHide(); UI.noClick = true; setTimeout(() => UI.noClick = false, 60); if (ev?.type === 'pointerup' && UI.sel !== k) clickCard(k); return; }  // held to read: let go selects it
    if (!on) return; ghost?.remove(); UI.drag = false; UI.dragNb = null; UI.noClick = true; setTimeout(() => UI.noClick = false, 60);
    if (ev && ev.type === 'pointerup') {
      const el2 = document.elementFromPoint(ev.clientX, ev.clientY), c = CARDS[G.hand[k]];
      const ban = el2?.closest?.('#gIntents [data-k]'), onCard = el2?.closest?.('#gHand .card'), j = onCard ? [...$('gHand').children].indexOf(onCard) : -1;
      if (ban) { UI.sel = k; anchored({x: ev.clientX, y: ev.clientY}, () => clickIntent(+ban.dataset.k)); }  // Bribe / Tip Off onto the move
      else if (j >= 0 && j !== k) { const [x] = G.hand.splice(k, 1); G.hand.splice(j, 0, x); UI.sel = null; UI.hkey = null; SFX.place(); render(); }  // anywhere else in the hand: reorder
      else if (ev.clientY < $('gBottom').getBoundingClientRect().top) {
        if (c.cls === 'conn' || c.tgt === 'none') { UI.sel = null; anchored({x: ev.clientX, y: ev.clientY}, () => clickCard(k)); }  // no target: drop anywhere on the map
        else { const w = worldAt(ev.clientX, ev.clientY), nb = nbAtScreen(ev.clientX, ev.clientY); if (w) window.GameTap(w.x, w.y, ev.clientX, ev.clientY, nb == null ? -1 : nb); }
      }
    }
    render();
  };
  addEventListener('pointermove', move, {passive: false}); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || !G || UI.drag || !UI.hits) return; const c = document.elementFromPoint(e.clientX, e.clientY); if (!c || c.id !== 'c') { if (UI.hover != null) { UI.hover = null; renderPeek(); } return; }
  const h = UI.hits.find(h => h.op != null && Math.hypot(h.x - e.clientX, h.y - e.clientY) <= h.r); const v = h ? h.op : null;
  if (v !== UI.hover) { UI.hover = v; renderPeek(); }
});
/* ---------- input ---------- */
function focusSame(name) {  // a card picked up: if any of its targets, or operations of the same card, are out of clear view, show the whole district
  const c = CARDS[name]; if (!c || !window.__map) return; const t = targetsFor(name), at = s => [SITES[s].x / 1000, SITES[s].y / 1000];
  const pts = Object.values(G.ops).filter(o => o.card === name).map(o => at(o.site)).concat(t.nbs.map(i => [NBD[i].c[0] / 1000, NBD[i].c[1] / 1000]), (t.ops || []).map(at), (t.rops || []).map(at));
  if (pts.length && !inClear(pts, null, 20)) camHome(600);
}
function clickCard(k) {
  if (!G || G.phase !== 'play') return;
  if (UI.swapMode) { SFX.tap('card'); return swapToggle(k); }
  UI.pending = null;
  if (UI.sel === k) { SFX.tap('off'); return putDown(); }
  if (!canPlay(k)) { SFX.tap('nope'); anchored(atCard(k), () => tip(whyNot(k))); return; }
  SFX.tap('card');
  const c = CARDS[G.hand[k]];
  UI.sel = k; UI.inspect = null; computeOpts(); render(); focusSame(G.hand[k]);
}
function putDown() {   // deselect everything and return to the whole district
  UI.sel = null; UI.pending = null; UI.pick = null; UI.inspect = null; UI.focus = null; UI.swapMode = false; UI.swapSel = []; render(); if (G?.phase === 'play' && !G.night) camHome(600); }
function whyNot(k) {
  const name = G.hand[k], c = CARDS[name], H = held(), ops = Object.values(G.ops);
  if (playsLeft() <= 0) return G.night ? 'The night is playing out.' : `No plays left this week. Buy another for ${playCost()} stacks, Swap the card, or End week.`;
  if (c.cls === 'op') { const r = H.map(i => placeReason(name, i)); return r.find(x => x.startsWith('No ')) ? `No ${NEEDS[c.op]} free in any neighbourhood you run.` : `All your neighbourhoods are full (${RULES.opsPerNb} operations each). Fill one to move into the next.`; }
  if (c.kind === 'upg') return !ops.length ? 'You need an operation first.' : Rules.C[name].past ? 'Overhaul needs an operation at level 3 or more.' : `Every operation is already at level ${Rules.lvlCap(G.gang, name)}.`;
  if (c.kind === 'enh') return ops.length ? `No operation can take ${c.title}.` : 'You need an operation first.';
  if (c.tgt === 'rivalnb') return `No ${RV().short} neighbourhood borders yours.`;
  if (c.tgt === 'rop') return `No ${RV().short} spot borders your turf.`;
  if (c.tgt === 'warrant') return 'No Warrant against you this week.';
  if (FXN(name) === 'Bribe') return 'None of your neighbourhoods has heat to cool.';
  return 'Nowhere to play that right now.';
}
function computeOpts() {  // previews for current selection
  UI.opts = {}; UI.pvPlan = {};
  if (UI.sel === null) return;
  const name = G.hand[UI.sel], c = CARDS[name], t = targetsFor(name), k = UI.sel;
  if (c.cls === 'op') t.nbs.forEach(i => { const s = siteOptions(name, i, 1)[0]; if (s) UI.opts['n' + i] = placeInfo(k, s.id).txt; });
  if (c.cls === 'upg') t.ops.forEach(s => { UI.opts['o' + s] = opInfo(k, s); });
  if (FXN(name) === 'Push') t.nbs.forEach(i => { UI.opts['n' + i] = G.nb[i].owner === 'me' ? `Stand firm: 🛡${num(defence(i))}→${num(defence(i) + 4)} vs ⚔${num(ocAtk(i))}` : `⚔${num(attack(i) + RT.moveAtk)} vs 🛡${num(ocDef(i))}: ${pushMargin(i) > 0 ? 'win ' + byText(pushMargin(i)) : byText(pushMargin(i))}`; });
  if (FXN(name) === 'Hit') t.rops.forEach(sid => { UI.opts['r' + sid] = `⚔${num(hitAtk(sid))} vs 🛡${num(ropDef(G.rops[sid]))}${hitMargin(sid) > 0 ? '' : ': ' + byText(hitMargin(sid))}`; });
  if (FXN(name) === 'Bribe') t.nbs.forEach(i => { UI.opts['n' + i] = `🔥${hv(G.nb[i].heat)}→${hv(Math.max(0, G.nb[i].heat - 2))}`; });
  if (FXN(name) === 'Lie Low') t.nbs.forEach(i => { UI.opts['n' + i] = '🔥 −1 everywhere · sells nothing'; });
  if (FXN(name) === 'Stand Firm') t.nbs.forEach(i => { UI.opts['n' + i] = '+3 🛡'; });
}
function tapReason(name, i) {
  const c = CARDS[name], st = G.nb[i], n = NBD[i].name;
  if (c.cls === 'op') return placeReason(name, i);
  if (c.cls === 'upg') return `${c.title} goes on one of your operations. Tap an operation’s badge instead.`;
  if (c.tgt === 'rivalnb') return st.owner === 'oc' ? `${n} doesn’t border anything you run.` : `Push targets a ${RV().short} neighbourhood next to yours.`;
  if (c.tgt === 'warrant') return 'Tap the police Warrant icon on the map.';
  if (c.tgt === 'rop') return `Tap one of ${RV().the}’s spots next to your turf.`;
  if (c.tgt === 'nb' || c.tgt === 'own') return st.owner === 'me' ? `${n} has no heat to cool.` : 'Tap one of your own neighbourhoods.';
  return 'That card doesn’t go there.';
}
function GameTapNb(i) {
  if (G && G.phase === 'play' && UI.sel !== null && !canPlay(UI.sel)) { SFX.tap('nope'); tip(whyNot(UI.sel)); return true; }
  if (!G) return false;
  if (G.phase === 'setup') { if (i === RT.district.hot) { SFX.tap('nope'); tip(`Nobody starts in ${NBD[i].name}. Take it later.`); return true; } if (NBD[i]) { SFX.tap('hood'); UI.setupPick = i; UI.setupGrp = startGroup(i); render(); } else tip(`Pick a neighbourhood inside ${DN()}.`); return true; }
  if (G.phase !== 'play') return false;
  if (!NBD[i]) { putDown(); return true; }  /* tapping outside the play area puts the cards down and zooms back out */
  if (UI.sel !== null) {
    const name = G.hand[UI.sel], c = CARDS[name], t = targetsFor(name);
    if (t.nbs.includes(i)) {
      if (c.cls === 'op') { const all = siteOptions(name, i, 999).map(s => s.id); UI.pending = {k: UI.sel, nb: i, sites: all.slice(0, 3), more: all.slice(3)};
        UI.siteOpts = {}; UI.pvLinks = {}; all.forEach(sid => { const r = placeInfo(UI.pending.k, sid); UI.siteOpts[sid] = r.txt; UI.pvLinks[sid] = r.links; });
        SFX.tap('hood'); render(); UI.zoomSel(i); return true; }
      const k = UI.sel; UI.sel = null; UI.pending = null; playOnNb(k, i); render(); return true;
    }
    const here = (t.ops || []).filter(s => SITES[s]?.nb === i && G.ops[s]);  // an operation card tapped on a district: offer the operations inside it
    if (here.length) { SFX.tap('hood'); UI.pending = {k: UI.sel, nb: i, ops: here, sites: [], more: []}; UI.pick = null; render(); UI.zoomSel(i); return true; }
    SFX.tap('nope'); tip(tapReason(name, i)); return true;
  }
  SFX.tap('hood'); UI.inspect = UI.inspect?.nb === i ? null : {nb: i}; render(); if (UI.inspect) UI.zoomTo(i); return true;
}
function GameTapOp(sid) {
  if (!G || G.phase !== 'play') return false;
  if (UI.sel !== null && !canPlay(UI.sel)) { SFX.tap('nope'); tip(whyNot(UI.sel)); return true; }
  if (UI.sel !== null) {
    const t = targetsFor(G.hand[UI.sel]);
    if (t.ops.includes(sid)) { const k = UI.sel; UI.sel = null; UI.pending = null; playOnOp(k, sid); render(); return true; }
    const name = G.hand[UI.sel], c = CARDS[name], o = G.ops[sid];
    if (c.cls === 'op') { SFX.tap('nope'); tip(`That’s your ${o.card}. Level it up with an Upgrade card.`); return true; }
    if (c.kind === 'upg') { SFX.tap('nope'); tip(o.lvl >= Rules.lvlCap(G.gang, name) ? `Your ${o.card} is at its top level for ${name}.` : 'Overhaul needs level 3 or more.'); return true; }
    if (c.kind === 'enh') { SFX.tap('nope'); tip(o.upg.includes(name) ? `Your ${o.card} already has ${c.title}.` : o.upg.length >= 2 ? `Your ${o.card} already has two enhancements.` : `${c.title} doesn’t fit a ${o.card}.`); return true; }
    return false;
  }
  SFX.tap('hood'); UI.inspect = UI.inspect?.op === sid ? null : {op: sid}; render(); if (UI.inspect) camLine(sid); else camHome(600); return true;
}
function GameTapRop(sid) {
  if (!G || G.phase !== 'play') return false; const r = G.rops[sid]; if (!r) return false;
  if (UI.sel !== null) { if (!canPlay(UI.sel)) { SFX.tap('nope'); tip(whyNot(UI.sel)); return true; } const t = targetsFor(G.hand[UI.sel]);
    if (t.rops.includes(sid)) { const k = UI.sel; UI.sel = null; playOnRop(k, sid); render(); return true; }
    if (CARDS[G.hand[UI.sel]].tgt === 'rop') { SFX.tap('nope'); tip('That spot isn’t next to your turf.'); return true; } return false; }
  SFX.tap('hood'); toast(`<b>${rName(r)}</b> · level ${r.lvl} · adds ${(rStr(r) * RULES.rHere).toFixed(1)} to their defence in ${NBD[r.nb].name}`); return true;
}
function GameTapSite(sid) {
  if (!UI.pending || UI.pending.ops) return false;
  if (UI.pending.more.includes(sid) && UI.pick !== sid) { SFX.tap('hood'); UI.pick = sid; const r = placeInfo(UI.pending.k, sid); UI.siteOpts[sid] = r.txt; UI.pvLinks[sid] = r.links; render(); camCentre(sid); return true; }
  UI.pick = null;
  const k = UI.pending.k; UI.pending = null; UI.sel = null; playOnSite(k, sid); render(); return true;
}
function clickIntent(k) {
  if (!G) return;
  const it = G.intents[k];
  if (UI.sel !== null) {
    const t = targetsFor(G.hand[UI.sel]);
    if (t.intents.includes(k)) { const j = UI.sel; UI.sel = null; playOnIntent(j, k); render(); return; }
  }
  if (it) { SFX.tap('hood'); UI.inspect = UI.inspect?.intent === k ? null : {intent: k}; render(); return; }
  if (it) toast(`<b>${it.who === 'OC' ? RV().short : 'Police'}:</b> ${intentText(it)}${it.kind === 'Push' ? `<br>${RV().short} attack <b>${ocAtk(it.nb).toFixed(1)}</b> vs your defence <b>${defence(it.nb).toFixed(1)}</b> (${defenceText(it.nb)}). No dice: higher wins and you hold on a tie, so <b>${holdMargin(it.nb) >= 0 ? `you hold ${byText(holdMargin(it.nb))}` : `you lose, ${byText(holdMargin(it.nb))}`}</b>. If you lose, your weakest operation there drops a level. Play Push on ${NBD[it.nb].name} to stand firm (+4), or add Muscle nearby.` : ''}${it.payback ? ' Payback for your price war.' : ''}`);
}
function doEndWeek(force) {  // pass this play, or end the turn after playing
  if (!G || G.phase !== 'play' || G.scoring) return;
  const n = G.hand.filter((x, k) => canPlay(k)).length, last = true, proj = calc(G.badBatch).total + G.carry;
  if (!force && last && proj < quota() && UI.armShort !== G.week + '|' + G.round) { UI.armShort = G.week + '|' + G.round; UI.armShortT = proj; endArmed = Date.now(); render();
    UI.armShortN = Math.min(n, playsLeft()); UI.inspect = null; UI.focus = null; render();
    setTimeout(() => { if (UI.armShort === G?.week + '|' + G?.round) { UI.armShort = null; endArmed = 0; render(); } }, 5000); return; }
  if (!force && n && last && proj >= quota() && Date.now() - endArmed > 3000) { endArmed = Date.now(); render(); tip(`You can still play ${Math.min(n, playsLeft())} card${Math.min(n, playsLeft()) > 1 ? 's' : ''} this week. Tap again to score.`); setTimeout(() => { endArmed = 0; render(); }, 3000); return; }
  if (!force && bossWeek() && !G.bossDone && UI.warOk !== G.week && !warTotals().win && warSplash('end')) return;   // behind in a war: the boss says so before the night
  endArmed = 0; UI.sel = null; UI.pending = null; UI.inspect = null; UI.undo = null; UI.swapMode = false; clearTimeout(roundTimer); roundTimer = 0;
  if (UI.instant) return resolveRound();
  runNight();
}

/* ---------- modals ---------- */
/* ---------- the title screen, from the art chat: the city at night (art/title_map.png + TITLE_DATA) ---------- */
/* Title screen: the city at night. Draws at art size on one small canvas that CSS scales up, so every effect sits on the same pixel grid.
   const t = createTitle({canvas, map: Image, data: TITLE_DATA, picks: [{key, id}], selected: key});
   t.select(key) lights a district up; t.pick(x, y) says which playable district is under a point; t.stop() ends it.
   A new playable district needs one line in picks. A new city needs a new title_map.png and title_data.js. */
const TITLE_GANGS = ['#2fb59f', '#d23b52', '#ff7d24', '#9a5cf0', '#f0cb1e', '#e6edf8'];   // Cartel, Family, Bikers, Set, Prairies, Syndicate
function createTitle({canvas, map, data, picks, selected, anchor = () => [.62, .46], calm = false, onFrame}) {
  const W = data.w, H = data.h, N = W * H, g = canvas.getContext('2d'), rnd = (a, b) => a + Math.random() * (b - a), any = a => a[Math.random() * a.length | 0];
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  // ---- the map file: palette index, district and light-up order per pixel
  const src = mk(W, H), sg = src.getContext('2d', {willReadFrequently: true}); sg.drawImage(map, 0, 0);
  const raw = sg.getImageData(0, 0, W, H).data, D = data.day.map(rgb), K = data.night.map(rgb), WINDOW = 67;
  const dark = K.map(c => [c[0] * .74, c[1] * .74, c[2] * .82]);                                    // the city asleep
  const lit = K.map((c, i) => { const d = D[i], m = (n, r, gr, b) => [c[0] * n + d[0] * r, c[1] * n + d[1] * gr, c[2] * n + d[2] * b];   // the same streets with the lamps on: warm roofs and walls, but still night
    return i >= 7 && i <= 11 ? m(.95, .2, .2, .1) : i >= 12 && i <= 16 ? m(1.15, .06, .06, .06) : i <= 6 ? m(.5, .5, .38, .25) : m(.42, .72, .58, .42); });
  const city = mk(W, H), cg = city.getContext('2d'), img = cg.createImageData(W, H), od = img.data, windows = [], shine = [];
  for (let i = 0; i < N; i++) { const p = raw[i * 4]; if (!p) continue; od[i * 4 + 3] = 255; const x = i % W, y = i / W | 0, d = raw[i * 4 + 1];
    if (p === WINDOW) windows.push({x, y, d, i, on: Math.random() < .62, t: rnd(1, 14), a: rnd(.6, 1)});
    if (p === 15 && d) shine.push({x, y, f: rnd(0, 6.3)}); }
  const mask = mk(W, H); { const q = mask.getContext('2d'); cg.putImageData(img, 0, 0); q.drawImage(city, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#9db4e6'; q.fillRect(0, 0, W, H); }
  const lights = {}; for (const p of picks) lights[p.id] = p.key === selected ? 1 : 0;
  const isLit = i => { const k = lights[raw[i * 4 + 1]]; return k > 0 && raw[i * 4 + 2] < k * 256; };
  function paintCity() { for (let i = 0; i < N; i++) { const p = raw[i * 4]; if (!p) continue; const c = (isLit(i) ? lit : dark)[p === WINDOW ? 28 : p], o = i * 4; od[o] = c[0]; od[o + 1] = c[1]; od[o + 2] = c[2]; } cg.putImageData(img, 0, 0); }
  paintCity();

  // ---- soft lights, made once
  const glows = new Map(); function glow(col, r) { const k = col + r; let c = glows.get(k); if (c) return c; c = mk(r * 2, r * 2); const q = c.getContext('2d'), z = q.createRadialGradient(r, r, 0, r, r, r), [a, b, d] = rgb(col);
    for (const [s, v] of [[0, 1], [.25, .5], [.55, .16], [1, 0]]) z.addColorStop(s, `rgba(${a},${b},${d},${v})`); q.fillStyle = z; q.fillRect(0, 0, r * 2, r * 2); glows.set(k, c); return c; }
  const shed = (col, r, x, y, a) => { g.globalCompositeOperation = 'lighter'; g.globalAlpha = a; g.drawImage(glow(col, r), Math.round(x - r), Math.round(y - r)); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };

  // ---- traffic on the real main roads and on the highways out of town
  const walk = pts => { const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return {pts, L, len: L[L.length - 1]}; };
  const roads = data.routes.map(walk), outs = data.exits.map(walk);
  const at = (r, s) => { let i = 1; while (i < r.L.length - 1 && r.L[i] < s) i++; const f = (s - r.L[i - 1]) / (r.L[i] - r.L[i - 1] || 1), a = r.pts[i - 1], b = r.pts[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const car = (r, out) => ({r, out, dir: Math.random() < .5 ? 1 : -1, s: rnd(0, r.len), v: rnd(5, 11) * (out ? 1.5 : 1)});
  const cars = [...Array(30)].map(() => car(any(roads))).concat([...Array(12)].map(() => car(any(outs), true))), cop = {...car(roads[0]), v: 17};
  const farms = [...Array(46)].map(() => ({x: rnd(-260, W + 260), y: rnd(-120, H + 160), f: rnd(0, 6.3)})).filter(p => p.x < -8 || p.x > W + 8 || p.y < -8 || p.y > H + 8);   // lone yard lights out on the prairie

  // ---- weather and trouble
  const rain = [...Array(150)].map(() => ({x: Math.random(), y: Math.random(), v: rnd(150, 240), l: rnd(3, 7) | 0, a: rnd(.16, .46)})), drops = [], flares = [];
  let vw = 1, vh = 1, px = 2, cam = null, last = 0, raf = 0, T = 0, nextFlare = 1.5, bolt = 0, nextBolt = rnd(9, 16), sel = picks.find(p => p.key === selected) || picks[0];
  function size() { const b = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, want = Math.max(2, Math.min(b.width / 400, b.height / 185)); px = Math.max(1, Math.round(want * dpr)) / dpr;   // whole device pixels only
    vw = Math.ceil(b.width / px) + 2; vh = Math.ceil(b.height / px) + 2; canvas.width = vw; canvas.height = vh; canvas.style.width = vw * px + 'px'; canvas.style.height = vh * px + 'px'; }
  const goal = () => { const c = data.centre[sel.id], [ax, ay] = anchor(vw * px, vh * px); return [c[0] - vw * ax, c[1] - vh * ay]; };
  function frame(now) { raf = requestAnimationFrame(frame); if (document.hidden) { last = now; return; } const ms = now - last; if (ms < 30) return; last = now; const dt = Math.min(.1, ms / 1000); T += dt;
    let moving = false; for (const p of picks) { const to = p === sel ? 1 : 0, k = lights[p.id]; if (k !== to) { lights[p.id] = to > k ? Math.min(1, k + dt / 1.5) : Math.max(0, k - dt / .8); moving = true; } } if (moving) paintCity();
    const q = goal(); if (!cam) cam = q; const e = 1 - Math.exp(-dt * 1.9); cam[0] += (q[0] - cam[0]) * e; cam[1] += (q[1] - cam[1]) * e;
    const wx = cam[0] + (calm ? 0 : Math.sin(T * .11) * 7), wy = cam[1] + (calm ? 0 : Math.cos(T * .083) * 4), x0 = Math.floor(wx), y0 = Math.floor(wy), dpr = window.devicePixelRatio || 1;
    canvas.style.transform = `translate(${-Math.round((wx - x0) * px * dpr) / dpr}px,${-Math.round((wy - y0) * px * dpr) / dpr}px)`;   // smooth drift in between art pixels
    const dot = (x, y, c, a = 1, w = 1, h = 1) => { g.globalAlpha = a; g.fillStyle = c; g.fillRect(Math.round(x) - x0, Math.round(y) - y0, w, h); g.globalAlpha = 1; };
    // the dark
    g.fillStyle = '#05060d'; g.fillRect(0, 0, vw, vh); shed('#1b2450', 260, W / 2 - x0, H / 2 - y0, .5);
    for (const r of outs) for (let s = 6; s < r.len; s += 5) { const [x, y] = at(r, s); dot(x, y, '#2a3050', Math.max(0, .75 - s / r.len), 2, 1); }
    for (const f of farms) dot(f.x, f.y, '#d9973c', .2 + .12 * Math.sin(T * .8 + f.f));
    // the city
    g.globalAlpha = .55; g.fillStyle = '#000'; g.globalAlpha = 1; g.drawImage(city, -x0, -y0);
    const c = data.centre[sel.id], lv = lights[sel.id]; shed('#f08a34', Math.round(c[2] * 1.5), c[0] - x0, c[1] - y0, .3 * lv * (1 + .1 * Math.sin(T * .7)));
    for (const s of shine) { const v = Math.sin(T * 1.3 + s.f); if (v > .55) dot(s.x, s.y, isLit(s.y * W + s.x) ? '#ffd58a' : '#5f86c4', (v - .5) * 1.1); }
    for (const w of windows) { if (!calm && (w.t -= dt) < 0) { w.on = Math.random() < (lights[w.d] > .5 ? .9 : .62); w.t = rnd(3, 16); } const L = isLit(w.i); if (w.on || (L && w.a > .75)) dot(w.x, w.y, L ? '#ffe09a' : '#e09a35', L ? 1 : w.a); }
    for (const k of cars) { k.s += k.dir * k.v * dt; if (k.s < 0 || k.s > k.r.len) { k.r = any(k.out ? outs : roads); k.dir = Math.random() < .5 ? 1 : -1; k.s = k.dir > 0 ? 0 : k.r.len; }
      const [x, y] = at(k.r, k.s), [bx, by] = at(k.r, Math.max(0, Math.min(k.r.len, k.s - k.dir * 2))), f = k.out ? Math.max(0, 1 - k.s / k.r.len) : 1; dot(bx, by, '#c8322f', .75 * f); dot(x, y, '#fff3cf', f); }
    if (!calm) { cop.s += cop.dir * cop.v * dt; if (cop.s < 0 || cop.s > cop.r.len) { cop.r = any(roads.slice(0, 8)); cop.dir = Math.random() < .5 ? 1 : -1; cop.s = cop.dir > 0 ? 0 : cop.r.len; }
      const [x, y] = at(cop.r, cop.s), red = (T * 3.2 | 0) % 2; shed(red ? '#ff2b3a' : '#2f6bff', 13, x - x0, y - y0, .6); dot(x, y, red ? '#ff5a62' : '#6fa0ff', 1, 2, 1); }
    // small gang-coloured trouble
    if (!calm && (nextFlare -= dt) < 0) { nextFlare = rnd(1.1, 2.8); const w = any(windows); flares.push({x: w.x, y: w.y, c: any(TITLE_GANGS), t: 0}); }
    for (let i = flares.length; i--;) { const f = flares[i]; f.t += dt / 2.6; if (f.t > 1) { flares.splice(i, 1); continue; } const k = Math.sin(f.t * Math.PI); shed(f.c, 17, f.x - x0, f.y - y0, .75 * k);
      dot(f.x - 1, f.y, f.c, k, 3, 1); dot(f.x, f.y - 1, f.c, k, 1, 3); dot(f.x, f.y, '#ffffff', k * .9); }
    // lightning: one soft flash, no strobe
    if (!calm && (nextBolt -= dt) < 0) { nextBolt = rnd(14, 28); bolt = 1; api.onBolt && api.onBolt(); } if (bolt > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = bolt * bolt * .34; g.drawImage(mask, -x0, -y0); g.globalAlpha = bolt * bolt * .07; g.fillStyle = '#8fa8e0'; g.fillRect(0, 0, vw, vh); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; bolt = Math.max(0, bolt - dt / .7); }
    // rain, in screen space
    const n = Math.round(rain.length * (.55 + .45 * Math.sin(T * .19)) * (vw * vh / 84000)); g.fillStyle = '#a9bde6';
    for (let i = 0; i < Math.min(n, rain.length); i++) { const r = rain[i]; if (!calm) { r.y += r.v * dt / vh; r.x -= r.v * .22 * dt / vw; } if (r.y > 1) { const sx = r.x * vw, sy = Math.random() * vh; drops.push({x: sx + x0, y: sy + y0, t: 0}); r.y = -.05; r.x = Math.random() * 1.15; } g.globalAlpha = r.a; for (let k = 0; k < r.l; k++) g.fillRect(Math.round(r.x * vw + k * .22), Math.round(r.y * vh - k), 1, 1); }
    g.globalAlpha = 1; for (let i = drops.length; i--;) { const d = drops[i]; d.t += dt; if (d.t > .22) { drops.splice(i, 1); continue; } dot(d.x, d.y, '#a9bde6', .4); if (d.t > .1) { dot(d.x - 1, d.y - 1, '#a9bde6', .25); dot(d.x + 1, d.y - 1, '#a9bde6', .25); } }
    onFrame && onFrame(api); }
  const api = {select(key) { sel = picks.find(p => p.key === key) || sel; }, get selected() { return sel.key; }, onBolt: null,
    where(id) { const c = data.centre[id]; return [(c[0] - cam[0]) * px, (c[1] - cam[1]) * px]; },   // CSS pixels, without the idle drift
    pick(x, y) { if (!cam) return null; const X = Math.round(x / px + cam[0]), Y = Math.round(y / px + cam[1]); if (X < 0 || Y < 0 || X >= W || Y >= H) return null; const d = raw[(Y * W + X) * 4 + 1], p = picks.find(q => q.id === d); return p ? p.key : null; },
    resize: size, stop() { cancelAnimationFrame(raf); removeEventListener('resize', size); }};
  addEventListener('resize', size); size(); raf = requestAnimationFrame(frame); return api; }

/* Logo in any city's name, from the game font's own letter shapes: worn bone faces, black edge, pink light behind. Returns a canvas at art size. */
function titleLogo(text, glyphs, s = 3) { const L = [...text.toUpperCase()], cols = L.map(c => c === ' ' ? 3 : (glyphs[c] || glyphs['-'])[0].length), rows = glyphs.A.length, gap = 1, w = (cols.reduce((a, b) => a + b, 0) + gap * (L.length - 1)) * s + 6, h = rows * s + 6;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), on = new Uint8Array(w * h); let X = 2;
  L.forEach((ch, n) => { const q = glyphs[ch]; if (q) q.forEach((r, y) => [...r].forEach((v, x) => { if (v === '#') for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) on[(2 + y * s + j) * w + X + x * s + i] = 1; })); X += (cols[n] + gap) * s; });
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x], put = (x, y, f) => { g.fillStyle = f; g.fillRect(x, y, 1, 1); }, noise = (x, y) => ((x * 73 + y * 151 + x * y * 31) % 97) / 97;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (at(x - 2, y - 2) && !at(x, y)) put(x, y, '#ff3e8e'); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) || at(x - 1, y - 1))) put(x, y, '#0b090d');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) { const k = (y - 2) / (rows * s), top = !at(x, y - 1) || !at(x - 1, y), low = !at(x, y + 1) || !at(x + 1, y), n = noise(x, y); put(x, y, n > .955 ? '#6b5a52' : top ? '#fff6dc' : low ? '#a5866a' : k > .55 && (x + y) % 2 && k + n * .4 > .8 ? '#c3a983' : '#dcc79c'); }
  return c; }
// Made by make_title_map.py. Everything here is in title_map.png pixels.
const TITLE_DATA = {
  w: 330, h: 316,
  centre: {"1":[77,176,61],"2":[146,117,30],"3":[142,229,82],"4":[123,74,37],"5":[161,89,29],"6":[209,81,49],"7":[147,148,35],"8":[157,48,58],"9":[211,150,56],"10":[77,116,58],"11":[195,214,77],"12":[252,113,43]},   // district id: [x, y, radius]
  day: ["#ff00ff","#0b090d","#2c2624","#4a423d","#6f645a","#96866f","#b8a684","#25371f","#375a3a","#4f6b3c","#769f58","#b4c27c","#262230","#2c3f63","#3d567f","#5577a6","#8fa9c4","#1b181f","#262230","#37313a","#4d454f","#857a74","#4d454f","#6f645a","#857a74","#b9a68a","#2c1b14","#553529","#8f6248","#d0a47c","#1b181f","#37313a","#4d454f","#857a74","#2c2624","#4a423d","#6b5a52","#96866f","#4a423d","#857a74","#a88f66","#cdb88b","#553529","#8f6248","#b0714a","#d0a47c","#553529","#8a6f4c","#a07f55","#cdb88b","#262230","#3b3242","#54485a","#857a74","#4d454f","#857a74","#b9a68a","#ead9b0","#3a2a24","#6b4a30","#94603f","#a5764f","#1b181f","#37313a","#6b5a52","#a58d66","#ead9b0","#f3bf4e","#e67c2c","#cc3b32"],
  night: ["#ff00ff","#05060b","#10111e","#1b1d2f","#282c43","#363b55","#434966","#0f161f","#182431","#202c37","#30414f","#445269","#0c0e18","#0e1a33","#142442","#1c3156","#304665","#0a0a18","#0e0f20","#141629","#1c1f36","#313653","#1c1f36","#282c43","#313653","#434968","#0e0c16","#1c1827","#302d40","#494965","#0a0a18","#141629","#1c1f36","#313653","#10111e","#1b1d2f","#26283e","#363b55","#1b1d2f","#313653","#3c3f56","#4a516e","#1c1827","#302d40","#3b3447","#494965","#1c1827","#303143","#38384c","#4a516e","#0e0f20","#15162c","#1e203b","#313653","#1c1f36","#313653","#434968","#565f84","#141320","#24212f","#312c3d","#383549","#0a0a18","#141629","#26283e","#3b3e55","#eac78c","#f3af3e","#e67223","#cc3628"],
  routes: [[[226,172],[222,172],[204,172],[198,174],[191,178],[180,184],[176,186],[166,192],[161,193],[158,195],[155,196],[152,196],[136,205],[133,206],[130,205],[123,191],[119,187],[118,183],[119,170],[119,167],[120,141],[122,138],[121,135],[120,131],[120,125],[120,121],[122,107],[120,104],[119,100]],[[169,278],[169,275],[164,263],[161,258],[159,254],[156,249],[155,245],[156,239],[155,224],[155,213],[157,204],[158,199],[157,194],[157,191],[157,186],[158,181],[158,176],[156,172],[156,164],[157,161],[156,158],[157,154],[160,148],[161,143],[162,139],[164,136],[166,129],[161,116]],[[169,278],[169,275],[164,264],[161,258],[159,253],[156,249],[156,246],[155,239],[154,225],[154,213],[157,204],[158,199],[157,195],[157,191],[157,185],[158,180],[157,175],[156,172],[156,167],[156,164],[157,160],[156,157],[159,148],[160,145],[162,137],[165,134],[166,129]],[[165,116],[160,119],[154,122],[147,126],[143,128],[134,130],[128,131],[118,134],[115,135],[106,135],[103,137],[94,138],[88,139],[84,140],[77,137],[70,135],[57,132],[53,132],[29,137],[25,138]],[[245,190],[242,190],[211,207],[180,224],[175,228],[142,247],[138,249],[135,249],[114,250]],[[114,250],[134,249],[138,249],[142,247],[175,228],[179,226],[198,215],[205,211],[211,207],[240,191],[245,190]],[[165,116],[154,122],[147,126],[143,127],[134,129],[128,131],[118,134],[115,135],[106,135],[103,137],[95,138],[88,139],[84,139],[76,137],[70,135],[68,134],[58,132],[53,132],[50,132],[29,137]],[[40,212],[42,161],[39,144],[40,130],[41,126],[42,105],[42,100],[43,95],[43,91],[42,88],[42,81]],[[42,81],[42,85],[43,91],[43,95],[42,99],[42,103],[42,107],[41,125],[40,129],[39,143],[42,160],[39,212]],[[234,220],[232,217],[231,214],[231,210],[231,203],[230,199],[227,195],[226,192],[226,185],[226,173],[225,159],[225,155],[224,152],[221,151],[217,148],[211,141],[210,136],[210,133],[210,130],[209,126],[209,122],[210,119],[212,111],[214,105],[217,102]],[[225,200],[229,197],[227,195],[226,188],[226,172],[225,158],[225,155],[224,152],[221,151],[217,148],[211,141],[210,136],[210,133],[209,126],[209,122],[209,119],[211,110],[214,105],[216,102],[219,100],[221,95]],[[164,117],[142,106],[143,82],[152,65],[158,54],[161,48],[165,42],[175,36],[178,33],[180,27]],[[150,127],[147,126],[157,127],[167,123],[165,117],[164,113],[166,110],[167,104],[168,98],[169,94],[171,88],[175,77],[178,72],[182,63],[186,58],[190,53],[195,49],[202,43]],[[127,200],[130,205],[133,206],[137,205],[150,197],[155,196],[165,193],[175,187],[184,182],[189,179],[197,175],[202,173],[210,172],[220,172],[225,172]],[[107,205],[112,201],[118,198],[128,192],[135,189],[138,186],[140,182],[143,180],[154,173],[143,179],[140,182],[138,185],[136,188],[120,197]],[[101,32],[102,50],[102,60],[102,70],[115,81],[118,83],[118,96],[119,100],[118,119]],[[157,127],[167,123],[165,116],[164,113],[167,108],[167,105],[169,97],[172,88],[175,77],[178,72],[182,62],[186,58],[190,54],[195,50]],[[180,27],[178,33],[176,36],[166,40],[164,43],[160,51],[157,55],[147,74],[143,82],[143,91],[143,98],[142,106]],[[122,137],[121,140],[119,164],[119,169],[119,176],[118,179],[118,184],[119,187],[122,190],[124,194],[128,201],[130,204],[132,206],[129,203]],[[119,101],[118,96],[118,84],[106,74],[103,72],[102,48],[102,34]],[[43,97],[42,102],[42,107],[41,110],[51,106],[59,105],[65,99],[66,81]],[[189,157],[191,155],[195,154],[198,155],[200,156],[221,156],[236,156],[240,156],[243,156]]],   // real main roads, for traffic
  exits: [[[25,138],[-295,150]],[[290,123],[610,129]],[[169,278],[188,598]],[[169,278],[91,589]],[[166,18],[309,-268]]],   // highways leaving town
  glyphs: {"A":[".##.","#..#","####","#..#","#..#"],"B":["###.","#..#","####","#..#","###."],"C":[".##.","#..#","#...","#..#",".##."],"D":["###.","#..#","#..#","#..#","###."],"E":["###","#..","###","#..","###"],"F":["###","#..","###","#..","#.."],"G":[".###","#...","#.##","#..#",".##."],"H":["#..#","#..#","####","#..#","#..#"],"I":["#","#","#","#","#"],"J":["...#","...#","...#","#..#",".##."],"K":["#..#","#.#.","##..","#.#.","#..#"],"L":["#..","#..","#..","#..","###"],"M":["#...#","##.##","#.#.#","#...#","#...#"],"N":["#...#","##..#","#.#.#","#..##","#...#"],"O":[".##.","#..#","#..#","#..#",".##."],"P":["###.","#..#","###.","#...","#..."],"Q":[".##.","#..#","#..#","#..#",".##."],"R":["###.","#..#","###.","#.#.","#..#"],"S":[".###","#...",".##.","...#","###."],"T":["###",".#.",".#.",".#.",".#."],"U":["#..#","#..#","#..#","#..#",".##."],"V":["#...#","#...#",".#.#.",".#.#.","..#.."],"W":["#...#","#.#.#","#.#.#","#.#.#",".#.#."],"X":["#...#",".#.#.","..#..",".#.#.","#...#"],"Y":["#...#",".#.#.","..#..","..#..","..#.."],"Z":["###","..#",".#.","#..","###"],"0":[".##.","#..#","#..#","#..#",".##."],"1":["##.",".#.",".#.",".#.","###"],"2":["###.","...#",".##.","#...","####"],"3":["###.","...#",".##.","...#","###."],"4":["#.#.","#.#.","####","..#.","..#."],"5":["####","#...","###.","...#","###."],"6":[".##.","#...","###.","#..#",".##."],"7":["####","...#","..#.",".#..",".#.."],"8":[".##.","#..#",".##.","#..#",".##."],"9":[".##.","#..#",".###","...#",".##."],".":[".",".",".",".","#"],"-":["...","...","###","...","..."],"'":["#","#",".",".","."]}};   // Silkscreen capitals, for the logo
/* ---- screens: modals: results, shop, game over, help, deck, start screen ---- */
const modal = (html, cls = '') => { $('gMbox').className = cls; $('gMbox').style.width = ''; $('gMbox').innerHTML = rvn(html); $('gModal').hidden = false; };
const closeModal = () => { if (UI.under) { const u = UI.under; UI.under = null; $('gMbox').replaceChildren(...u.nodes); $('gMbox').className = u.cls; return; } $('gModal').hidden = true; };   // the menu opened over a window (the shop…): closing it goes back to that window
UI.showResults = () => {
  if (!UI.instant && G.pendingRaids?.length && !UI.skipped) {  // the police finish the night before the ledger opens
    const rs = G.pendingRaids; G.pendingRaids = null; const L0 = CAM_MS + 150, gap = 1600 * NS, rn = [...new Set(rs.map(sid => SITES[sid]?.nb).filter(x => x != null))]; if (UI.camLock) nightCam(rn); else camNb(rn, 2);
    rs.forEach((sid, n) => nt(() => SITES[sid] && raidFx(sid), L0 + n * gap)); nt(() => UI.showResults(), L0 + rs.length * gap + 1400); return; }
  if (UI.skipped) G.pendingRaids = null;
  if (UI.instant) return;  // the bot and the skip loop move on themselves
  if (!UI.skipped && !UI.changesShown) { UI.changesShown = true; if (diffFx(calc(), true)) { nt(() => UI.showResults(), 2400); return; } }  // the rival's growth and any spread, seen before the shop
  UI.changesShown = false; nightOn(false);
  $('gToast').innerHTML = ''; document.querySelectorAll('.gtip').forEach(x => x.remove()); $('gPhone').classList.remove('on');
  UI.news = [...new Set([...(UI.nightLog || []), ...G.events])]; UI.nightLog = []; UI.newsWeek = G.week; UI.toShop();  // the count was the payout moment: no ledger
};
UI.toShop = () => { if (G.ocLoot && !UI.instant) return showOcLoot(() => UI.toShop()); if (G.ocLoot) { addConn(G.ocLoot[0]); G.bonusSlot = (G.bonusSlot || 0) + 1; G.ocLoot = null; }
  if (G.spoils?.length) { if (UI.instant || QUIET) { G.spoils.forEach(s => addCard(s.cards[0])); G.spoils = []; } else return showSpoils(() => UI.toShop()); }
  UI.toShop0(); };
function showSpoils(after) {   // the rival's cards you took: pick one for your deck
  const s = G.spoils[0]; SFX.jingle?.();
  modal(`<div class="stamp ok">Spoils</div><h2>${s.why}</h2><p>Take one of ${RV().the}’s cards into your deck.</p>
    <div class="shopGrid">${s.cards.map((n, j) => `<div class="card">${cardHTML(n, `<span class="price"><button data-sp="${j}">Take it</button></span>`)}</div>`).join('')}</div>`);
  fitShop(); $('gMbox').querySelectorAll('[data-sp]').forEach(b => b.onclick = () => { const n = s.cards[+b.dataset.sp]; G.spoils.shift(); addCard(n); tip(`${nameOf(n)} joins your deck.`); closeModal(); after(); });
}
UI.toShop0 = () => { G.rerollN = 0; rollShop(); G.phase = 'shop'; UI.showShop(); };
UI.showShop = () => {
  const costs = [], rc = rerollCost(), hn = hotNb(), payOk = !(G.cash < payoffCost() || hn == null || G.nb[hn].heat < .5 || G.payoffWeek === G.week);
  const news = UI.newsWeek === G.week && UI.news?.length ? `<div class="news">${UI.news.slice(0, 4).map(x => `<div>${x}</div>`).join('')}</div>` : '';
  modal(`<div class="shopTop"><span class="cash">${stk(G.cash)}</span><span class="meta">${svg('cards')}${G.deck.length} · ${svg('slots')}${G.conns.length}/${connSlots()}</span><button class="galt po" id="gPayoff" ${payOk ? '' : 'disabled'} aria-label="Pay off a contact">${svg('badge')}${svg('flame', 'fl')}−3${hn != null ? ` <small>${NBD[hn].name}</small>` : ''} ${stk(payoffCost())}</button><button class="galt rr" id="gReroll" ${G.cash < rc ? 'disabled' : ''} aria-label="Reroll">↻ ${stk(rc)}</button></div>${news}
    <div class="shopGrid">${G.shop.map((o, n) => `<div class="card${o.sold ? ' sold' : ''}${o.rival ? ' rv' : ''}" data-card="${o.name}">${o.rival ? `<span class="rvtag">${RV().short}</span>` : ''}${cardHTML(o.name, `<span class="price"><b class="gold">${stk(priceOf(o.name))}</b><button data-buy="${n}" ${o.sold || G.cash < priceOf(o.name) ? 'disabled' : ''}>${o.sold ? 'Got' : 'Buy'}</button></span>`, true)}</div>`).join('')}</div>
    ${costs.length ? `<div class="svc">` : ''}${costs.map(x => `<button class="galt" data-rm="${x}" ${G.cash < removeCost() ? 'disabled' : ''} aria-label="Drop ${x}">✕ ${x} ${stk(removeCost())}</button>`).join('')}${costs.length ? '</div>' : ''}
    <button class="gbig" id="gNext">Week ${G.week + 1} ▶</button>`, 'shop');
  $('gMbox').querySelectorAll('[data-buy]').forEach(b => b.onclick = () => UI.buy(+b.dataset.buy));
  $('gMbox').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { if (G.cash < removeCost()) return; G.cash -= removeCost(); const x = b.dataset.rm; G.deck.splice(G.deck.indexOf(x), 1); for (const p of [G.disc, G.draw]) { const d = p.indexOf(x); if (d >= 0) { p.splice(d, 1); break; } } UI.showShop(); });
  $('gReroll').onclick = UI.reroll; $('gPayoff').onclick = UI.payoff; $('gNext').onclick = UI.next;
  shopHold(); fitShop();
};
function fitShop() {   // cards as large as the window allows, the whole row on screen: never scrolled, so the rival's card is never hidden off the edge
  const box = $('gMbox'), g = box.querySelector('.shopGrid'), n = g?.children.length; if (!n) return; const ui = parseFloat(getComputedStyle(box).zoom) || 1, shop = box.classList.contains('shop'), gap = innerHeight < 520 ? 7 : 12;
  const W = shop ? Math.min(innerWidth - 16, 1240 * ui) / ui - 28 : box.clientWidth - 40, other = [...box.children].filter(x => x !== g).reduce((a, x) => a + x.getBoundingClientRect().height / ui + 9, 0), H = (innerHeight - 24) / ui - 28 - other - (innerHeight < 520 ? 48 : 56);
  const z = Math.max(.7, Math.min(2, (W - gap * (n - 1) - 8) / n / 100, H / 140)); g.style.gap = gap + 'px'; g.style.setProperty('--sz', z.toFixed(3)); if (shop) box.style.width = Math.ceil(Math.max(560, n * 100 * z + gap * (n - 1) + 40)) + 'px'; else box.style.width = ''; }
addEventListener('resize', () => { if (!$('gModal').hidden && $('gMbox').querySelector('.shopGrid')) fitShop(); });
function shopHold() {  // hold a shop card to read all of it, like the hand
  const box = $('gCard'); let tm = 0;
  const hide = () => { clearTimeout(tm); box.hidden = true; box.classList.remove('over'); };
  $('gMbox').querySelectorAll('.shopGrid .card[data-card]').forEach(el => {
    el.onpointerdown = e => { if (e.target.closest('button')) return; SFX.tap('item'); clearTimeout(tm); tm = setTimeout(() => { const name = el.dataset.card, c = CARDS[name];
      box.innerHTML = `<div class="ct">${cardHTML(name)}</div>`; box.style.setProperty('--tc', cardCol(name)); box.classList.add('over'); box.hidden = false;
      const r = el.getBoundingClientRect(); anchorBox(box, r.left + r.width / 2, r.top); }, 280); };
    el.onpointerup = el.onpointercancel = el.onpointerleave = hide; el.oncontextmenu = e => e.preventDefault(); });
}
UI.buy = n => {
  const o = G.shop[n], c = CARDS[o.name], p = priceOf(o.name);
  if (o.sold) return; if (G.cash < p) { SFX.tap('nope'); return; }
  if (c.cls === 'conn') { if (G.conns.includes(o.name)) return SFX.tap('nope'), tip('You already have that Connection.'); if (G.conns.length >= connSlots()) return SFX.tap('nope'), tip('All Connection slots are full.'); addConn(o.name); tip(`${nameOf(o.name)} is yours.`); } else { addCard(o.name, 'hand'); if (!G.hand.includes(o.name)) tip(`Hand full: ${o.name} goes to your draw pile.`); }
  G.cash -= p; o.sold = true; SFX.shop('buy'); UI.showShop(); render();
};
UI.payoff = () => { const i = hotNb(); if (G.payoffWeek === G.week || G.cash < payoffCost() || i == null || G.nb[i].heat < .5) return SFX.tap('nope'); SFX.shop('payoff'); G.cash -= payoffCost(); G.nb[i].heat = Math.max(0, G.nb[i].heat - 3); G.payoffN = (G.payoffN || 0) + 1; G.payoffWeek = G.week; UI.showShop(); render(); };
UI.reroll = () => { const c = rerollCost(); if (G.cash < c) return SFX.tap('nope'); SFX.shop('reroll'); G.cash -= c; G.rerollN++; G.stats.rerolls++; rollShop(); UI.showShop(); render(); };
UI.next = () => { closeModal(); $('gCard').hidden = true; $('gCard').classList.remove('over'); UI.news = null; G.week++; startWeek(); if (G.week === RULES.weeks) toast(`Final week. Hit this quota and ${DN()} is yours.`); };
UI.showOver = (win, why) => {
  const tip = {family: 'The Family wins tall: a few operations, levelled high with Promotions and Overhauls, kept safe from Hits.', cartel: 'The Cartel wins wide: many links that keep running week after week.', set: 'The Set wins loud: hold the block, win the fights, and keep the heat in check.'}[G.gang];
  const b = G.lastCalc;
  (win ? () => SFX.win() : () => SFX.fail())(); setTimeout(() => SFX.stamp(), 300); if (!win) strobe('loss'); modal(`<div class="stamp ${win ? 'ok' : 'bad'}">${win ? `${DN()} is yours` : / wanted /.test(why) ? 'Short' : 'Squeezed out'}</div><h2>${win ? `${DN()} is yours.` : 'It’s over.'}</h2><p>${win ? `You met all ${RULES.weeks} weekly quotas.` : why}</p>
    <h3>The ledger</h3><ul><li>Weeks survived: <b>${G.takes.length}</b> of ${RULES.weeks}; best week <b>${fmt(G.stats.best)}</b></li>
    <li>Last week: ${b ? `Base Value ${fmt(b.product)} × Cut ${b.cut.toFixed(1)} × Street Value ${b.street.toFixed(1)} = ${fmt(b.total)}` : '—'}</li>
    <li>Neighbourhoods held: <b>${held().length}</b> of ${IDS.length}; lost to ${RV().the} this run: <b>${G.stats.nbLost}</b></li>
    <li>Raids: <b>${G.stats.raids}</b>; hits: <b>${G.stats.hits}</b>; hottest heat <b>${hv((G.stats.peakHeat || 0))}</b></li>
    <li>${GANG().name}. Connections: ${G.conns.length ? G.conns.map(c => `<b>${CARDS[c].title}</b>`).join(', ') : 'none'}; rerolls ${G.stats.rerolls}</li></ul>
    <p class="quiet">${tip}</p><p class="quiet small">Seed ${G.seed}</p>
    <div class="btns"><button class="gbig" id="gNew">New run</button><button class="galt" id="gSame">Same seed again</button></div>`);
  $('gNew').onclick = () => begin(); $('gSame').onclick = () => begin(G.seed);
};
function showHelp() {
  const gg = GANG();
  modal(`<h2>How to play</h2>
    <p>Run ${DN()} for your gang on real streets and buildings. Your Boss wants a quota every week; miss one and the run ends. Survive ${RULES.weeks} weeks to win.</p>
    <ul><li><b>Plan, then night.</b> Each week you see the rival’s and the police’s moves first. Play your cards (${RULES.basePlays} plays a week; buy more with stacks), then End week.</li>
    <li><b>Base × Cut × Street Value = Cash.</b> Every line from a Lab (S1) through a Stash (S2) to a seller (S3) pays its Lab’s full Base × the Stash’s cut × the seller’s Street Value. Busy streets sell higher.</li>
    <li><b>Every operation earns its own $ too,</b> linked or not, so adding one never costs you. Links form by themselves, best lines first, up to each operation’s link count.</li>
    <li><b>Links grow:</b> every week a link survives it carries ${Math.round(RT.linkBuff * 100)}% more. Breaking it starts it again.</li>
    <li><b>Skim:</b> a link loses ${Math.round(RT.skim * 100)}% on the way (${Math.round(RT.skimBorder * 100)}% near the rival) unless Crew escort it.</li>
    <li><b>Levels:</b> Upgrade cards raise an operation to level 3.${gg.maxLvl > 3 ? ' Overhaul takes it further, up to ' + gg.maxLvl + '.' : ''}</li>
    <li><b>Moving in:</b> once a neighbourhood has 3 operations, you can open one in an empty neighbour; that takes it. Up to ${RULES.opsPerNb} per neighbourhood.</li>
    <li><b>Heat</b> builds each week and cools by ${RULES.cool} (${RULES.homeCool} away from the rival). From ${RULES.warrantHeat} the police may serve a Warrant; at ${raidAt()} they raid.</li>
    <li><b>${gg.name}: ${gg.title}.</b> ${gg.perks.join(' ')} Catch: ${gg.catch} ${gg.shop}</li>
    <li><b>Control:</b> if the rival holds ${Math.round(RULES.ocLoseAt * 100)}% of ${DN()} at the end of a week, you get one week’s warning, then the run is over.</li>
    <li><b>Stacks</b> are what you spend in the shop: ${RULES.stackBase} for meeting the quota, more for beating it and for saving.</li></ul>
    <div class="btns"><button class="gbig" id="gOk">Got it</button></div>`);
  $('gOk').onclick = closeModal;
}
function showDeck() {
  const cnt = {}; G.deck.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
  modal(`<h2>Your deck (${G.deck.length})</h2><p class="quiet">Draw pile ${G.draw.length} · discard ${G.disc.length}</p>
    <ul>${Object.entries(cnt).sort().map(([x, n]) => `<li><b>${x}</b> ×${n} <span class="quiet">— ${CARDS[x].stat}</span></li>`).join('')}</ul>
    <div class="btns"><button class="gbig" id="gOk">Close</button></div>`);
  $('gOk').onclick = closeModal;
}
function showLog() { modal(`<h2>Log</h2><ul>${G.log.slice().reverse().map(x => `<li>${x}</li>`).join('')}</ul><div class="btns"><button class="gbig" id="gOk">Close</button></div>`); $('gOk').onclick = closeModal; }
function startScreen() {  // the title: Winnipeg at night, the districts listed on the left; picking one lights it up, Play goes in
  G = null; UI.under = null; closeModal(); UI.city = true; UI.inspect = null; document.body.classList.add('city');
  window.CityMap?.setFocus?.(null); lastIns = '';
  UI.distSel = UI.distSel && Rules.DISTRICTS[UI.distSel] ? UI.distSel : DIST;
  $('gCity').hidden = false; distPick(); titleStart(); render();
}
const TITLE_IMG = typeof Image !== 'undefined' ? new Image() : null;
function titleStart() {   // one small canvas, scaled up by CSS; stops when Play is pressed
  if (UI.title) { UI.title.stop(); UI.title = null; }
  if (!CITY.titleArt) { UI.title = plainTitle(); if (!$('tLogo').firstChild) { const lg = titleLogo(CITY.name, TITLE_DATA.glyphs); lg.id = 'tLogoC'; $('tLogo').append(lg); fitLogo(); } return; }   // a city with no title art yet: its own city picture at night
  const go = () => { const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, picks = Object.entries(Rules.DISTRICTS).map(([key, d]) => ({key, id: d.title}));
    UI.title = createTitle({canvas: $('tCity'), map: TITLE_IMG, data: TITLE_DATA, picks, selected: UI.distSel, calm, anchor: (w, h) => w > h ? [.66, .5] : [.5, .42]});
    UI.title.onBolt = () => { try { RAIN.event('bolt', 400); } catch (_) {} };
    $('tCity').onclick = e => { const k = UI.title?.pick(e.clientX, e.clientY); if (k) choose(k); }; };
  if (!$('tLogo').firstChild) { const lg = titleLogo(CITY.name, TITLE_DATA.glyphs); lg.id = 'tLogoC'; $('tLogo').append(lg); fitLogo(); }
  if (TITLE_IMG.complete && TITLE_IMG.naturalWidth) go(); else { TITLE_IMG.onload = go; if (!TITLE_IMG.src) TITLE_IMG.src = 'art/title_map.png'; }
}
function plainTitle() {   // the city view at night, scaled up to cover the screen in whole pixels; districts are picked from the list
  const cv = $('tCity'), g = cv.getContext('2d'), im = new Image(), V = CITY.cityView || {}; let on = true;
  const fit = () => { if (!im.naturalWidth) return; const k = Math.max(1, Math.ceil(Math.max(innerWidth / im.naturalWidth, innerHeight / im.naturalHeight))); cv.style.transformOrigin = '0 0';
    cv.style.transform = `translate(${Math.round((innerWidth - im.naturalWidth * k) / 2)}px,${Math.round((innerHeight - im.naturalHeight * k) / 2)}px) scale(${k})`; };
  im.onload = () => { if (!on) return; cv.width = im.naturalWidth; cv.height = im.naturalHeight; cv.style.width = im.naturalWidth + 'px'; cv.style.height = im.naturalHeight + 'px'; g.drawImage(im, 0, 0); fit(); };
  im.src = CITY.titleImage || (V.file || '').replace('{season}', 'summer').replace('{time}', 'night'); addEventListener('resize', fit);
  return {stop() { on = false; removeEventListener('resize', fit); }, select() {}, pick() { return null; }}; }
function fitLogo() { const lg = $('tLogoC'); if (!lg) return; const dpr = devicePixelRatio || 1, w = Math.min(innerWidth * (innerWidth > innerHeight ? .42 : .8), 560), k = Math.max(1, Math.floor(w / lg.width * dpr)) / dpr; lg.style.width = lg.width * k + 'px'; }
function choose(k) { UI.distSel = k; UI.title?.select(k); SFX.tap?.('district'); distPick(); }   // lights the district up; no reload until Play
function distPick() {   // the district select: the only place a district's rule is ever shown, like a Balatro deck
  $('gDist').innerHTML = Object.entries(Rules.DISTRICTS).map(([k, d]) => `<button class="d${k === UI.distSel ? ' on' : ''}" role="radio" aria-checked="${k === UI.distSel}" data-d="${k}">${d.name}<span><em>${d.tag}:</em> ${d.rule}</span></button>`).join('');
  $('gDist').querySelectorAll('[data-d]').forEach(b => b.onclick = () => choose(b.dataset.d));
}
function playDistrict() {   // Play: the district loaded is the one picked, so go in; another district loads its map first, then goes straight in
  if (UI.entering) return;
  if (UI.distSel && UI.distSel !== DIST) return switchDistrict(UI.distSel);
  enterDistrict();
}
async function switchDistrict(k) {   // load another district in place: no page reload, so fullscreen and the app's preview are kept
  UI.entering = performance.now(); const fade = $('gFade'); fade.classList.add('top'); requestAnimationFrame(() => fade.classList.add('on'));
  try {
    const d = await (await fetch(CITY.game(k))).json(); loadData(d); UI.bh = null; UI.homeV = null;
    try { const q = new URLSearchParams(location.search); q.set('district', k); history.replaceState(null, '', location.pathname + '?' + q + location.hash); } catch (_) {}   // a reload keeps the district
    setMapSource(mapSrc());
    const CM = window.CityMap; if (CM?.roads) buildRoads({roads: CM.roads(), districts: []});
    UI.entering = 0; enterDistrict();
  } catch (e) { console.error(e); UI.entering = 0; fade.classList.remove('on', 'top'); toast('That district could not be loaded. Try again.'); }
}
const PIXEL = CITY.pixel, hasPixel = () => PIXEL.includes(DIST);   // districts with pixel art (pixel/<district>/); any other draws live
function stageLoad() {  // the map draws the district once at load; show its progress until it's ready
  const bar = $('gLoad'), st = window.CityMap?.stageStatus?.(); if (!bar) return;
  if (!st || st.ready || !st.on) { bar.hidden = true; return; }
  bar.hidden = false; bar.firstElementChild.style.width = Math.round(100 * (st.progress || 0)) + '%'; setTimeout(stageLoad, 250); }
function enterDistrict() {  // the title dips to black, the district stage swaps in behind it, then fades up
  UI.entering = performance.now(); SFX.whoosh(); const fade = $('gFade'); fade.classList.add('top'); requestAnimationFrame(() => fade.classList.add('on'));
  setTimeout(() => { UI.title?.stop(); UI.title = null; UI.city = false; UI.entering = 0; $('gCity').hidden = true; document.body.classList.remove('city'); window.CityMap?.flyTo?.({nb: IDS, pad: 1.1, instant: true});
    if (mapSrc() === 'pixel') { if (!hasPixel()) { window.CityMap?.setPixelSnap?.(false); window.CityMap?.setStageSource?.('live', {name: DIST}); } window.CityMap?.setStage?.(IDS, {dim: 1, clamp: true, instant: true}); } setScale(UI.scaleI ?? 1); UI.lock(); begin(); setTimeout(() => { fade.classList.remove('on'); setTimeout(() => fade.classList.remove('top'), 500); }, 250); }, 600);
}
function cityMask(g, NB, px) {  // dim everything outside the playable district, pulse the one you can play
  if (!UI.city) return; const ids = new Set(IDS), t = performance.now();
  const fk = UI.entering ? Math.min(1, (t - UI.entering) / 850) : 0; const d0 = mapSrc() === 'pixel' ? .3 : .62; g.fillStyle = `rgba(6,8,11,${(d0 + (.99 - d0) * fk).toFixed(3)})`;   // the pixel city stays visible around Downtown NB.forEach((n, i) => { if (!ids.has(i)) g.fill(n.path, 'evenodd'); });
  const a = .5; g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.6 * px;
  IDS.forEach(i => NB[i] && g.stroke(NB[i].path)); g.fillStyle = 'rgba(255,255,255,.06)'; IDS.forEach(i => NB[i] && g.fill(NB[i].path, 'evenodd'));
  window.CityMap?.redraw?.();
}
function pickGang() {   // both gangs open from the first run
  const card = k => { const g = Rules.GANGS[k]; return `<div class="gang ${k}"><img class="tat" src="art/gangs/${k}-tattoo.png" alt="" width="136" height="168"><div class="gtx"><h3>${g.name}</h3><p class="boss">${g.title} · Boss: ${g.boss}</p><ul>${g.perks.map(p => `<li>${p}</li>`).join('')}<li class="bad">Catch: ${g.catch}</li><li class="quiet">${g.shop}</li></ul><button class="gbig" data-gang="${k}">Play ${g.name}</button></div></div>`; };
  modal(`<h2>Choose your gang</h2><div class="gangs">${Object.keys(Rules.GANGS).map(card).join('')}</div>`, 'gangpick');
  $('gMbox').querySelectorAll('[data-gang]').forEach(b => b.onclick = () => { setGang(b.dataset.gang); closeModal(); SFX.tap('district'); render(); });
}
function begin(seed) { setTimeout(() => SFX.loops(), 50);
  seed = seed ?? (Number(new URLSearchParams(location.search).get('seed')) || Math.floor(Math.random() * 1e9));
  document.body.classList.remove('tallied'); newGame(seed); closeModal(); UI.sel = null; UI.pending = null; UI.inspect = null; UI.fit(); render();
  if (!G.gang) pickGang();
}


/* ---------- drawing on the map ---------- */
/* ---- the war splash: the rival boss announces each war, with both totals, what is at stake and what could close the gap ---- */
const WAR_TAUNT = {
  cartel: ['You’re standing on our money.', 'We’ve buried bigger crews than yours.', 'Every road in this city pays us. Tonight, so do you.', 'Last war. Hand over the keys to the city.'],
  family: ['This is family business, and you’re not family.', 'We were here before these streets had names.', 'Respect is owed. Tonight we collect.', 'Kiss the ring or leave the city.'],
  set: ['The block is ours. Come get it.', 'We don’t knock. We pull up.', 'Every corner you’ve got, we want.', 'Last chance to run.']};
const firstWar = () => G.week === RT.war.every;
function warIfLost() {   // this week's Cash if the war goes against you: your weakest turf loses a level and empties go to them
  const s = warStakes(), d = preview(() => s.mine.forEach(i => { opsIn(i).forEach(o => levelDown(o)); if (!opsIn(i).length) G.nb[i].owner = 'oc'; })).dv;
  const now = calc(G.badBatch).total + (G.carry || 0); return {now, lost: now + d, won: now + s.loot};
}
function warGain(name) {   // roughly what a card in hand adds to your war total (⚔ + 1.5 × 🛡), and how to say it
  const c = CARDS[name], W = RT.war, f = FXN(name), B = board();
  try {
    if (c.op) { const o = {card: name, op: c.op, nb: -1, site: -1, lvl: 1, enh: [], age: 0}; return {v: Rules.stat(B, o, 'atk') + W.defW * Rules.stat(B, o, 'def')}; }
    const ex = Rules.C[name]?.ex; if (ex && (ex.atk || ex.def)) return {v: (ex.atk || 0) + W.defW * (ex.def || 0)};
    if (f === 'Stand Firm') return {v: Object.keys(F().standFirm || {}).length ? 0 : 3};
    if (f === 'Push') return {v: F().pushWon ? 0 : 4, note: 'if the Push wins'};
    if (f === 'Upgrade') { let best = 0; for (const o of B.ops) { const up = {...o, lvl: o.lvl + 1}, k = s => Rules.stat(B, s, 'atk') + W.defW * Rules.stat(B, s, 'def'); best = Math.max(best, k(up) - k(o)); } return {v: best}; }
  } catch (_) {}
  return {v: 0};
}
function warHelp(t) {   // up to three cards in hand that would close the gap, then an extra play if one can be bought
  const seen = new Set(), out = [];
  G.hand.forEach(n => { if (seen.has(n)) return; seen.add(n); const g = warGain(n); if (g.v >= .5) out.push({name: n, v: g.v, note: g.note}); });
  out.sort((a, b) => b.v - a.v); const rows = out.slice(0, 3).map(r => `<li><b>${nameOf(r.name)}</b> <span class="ok">+${Math.round(r.v)}</span>${r.note ? ` <small>${r.note}</small>` : ''}</li>`);
  if (playsLeft() <= 0 && out.length && G.cash >= playCost()) rows.push(`<li><b>Buy a play</b> <span class="gold">${stk(playCost())}</span> <small>to play one of these</small></li>`);
  if (!rows.length) return `<p class="wsub">Nothing in your hand adds strength. Crew, ⚔ and 🛡 enhancements and Stand Firm do.</p>`;
  return `<p class="wsub">${t.win ? 'To stretch your lead:' : 'To close the gap:'}</p><ul class="whelp">${rows.join('')}</ul>`;
}
function warSplash(mode = 'info') {   // mode: 'start' (week opens), 'info' (war chip), 'end' (End week while behind)
  if (!G || UI.instant || QUIET || !bossWeek() || G.bossDone) return false;
  const t = warTotals(), s = warStakes(), c = warIfLost(), q = quota(), me = Math.round(t.me), them = Math.round(t.them), gap = t.margin ? Math.max(1, Math.round(Math.abs(t.margin))) : 0;
  const n = Math.max(0, Math.round(G.week / RT.war.every) - 1), taunt = (WAR_TAUNT[G.rival] || WAR_TAUNT.cartel)[Math.min(3, n)], nm = a => a.map(i => NBD[i].name).join(' and ');
  const share = Math.max(.04, Math.min(.96, t.me / Math.max(1e-9, t.me + t.them))), dead = c.lost < q;
  const state = t.win ? `<b class="ok">You’re ahead by ${gap}</b>` : gap === 0 ? `<b class="bad">Tied, and ties go to them</b>` : `<b class="bad">You’re ${gap} behind</b>`;
  modal(`<div class="wtop"><img class="wtat" alt="" src="art/gangs/${G.rival}-tattoo.png"><div class="wid"><span class="wk">${firstWar() ? 'First war' : G.week >= RULES.weeks ? 'Final war' : 'War'} · week ${G.week}</span><b class="wboss">${rivalBoss()}</b><span class="wgang">${RV().The}</span><q>${taunt}</q></div></div>
    <div class="wbar" style="--p:${(share * 100).toFixed(1)}%;--me:${meCol()};--them:${themCol()}"><span class="wme">You ${me}</span><span class="wthem">${them} ${RV().short}</span></div>
    <p class="wstate">${state}. No dice: the bigger total wins tonight.</p>
    <div class="wstakes"><div class="ok"><b>Win</b> ${s.theirs.length ? nm(s.theirs) + ', ' : ''}+${fmt(s.loot)} loot and ${RT.war.stacks} stacks.</div>
      <div class="bad"><b>Lose</b> your operations in ${nm(s.mine) || 'your weakest turf'} drop a level. Cash after: <b>${usd(c.lost)}</b> against <b>${usd(q)}</b>.${dead ? ' <b>That ends the run.</b>' : ''}</div></div>
    ${warHelp(t)}
    <div class="wbtn">${mode === 'end' ? `<button class="galt" id="wBack">Keep planning</button><button class="gbig" id="wGo">Fight</button>` : `<button class="gbig" id="wGo">Ready</button>`}</div>`, 'warsplash');
  try { SFX.whoosh(); if (mode !== 'info') RAIN.event('warHit', 200); } catch (_) {}
  $('wGo').onclick = () => { closeModal(); if (mode === 'end') { UI.warOk = G.week; doEndWeek(); } };
  if ($('wBack')) $('wBack').onclick = () => closeModal();
  return true;
}
/* ---- winter weather (from the art chat): wind and blown snow instead of rain, a gust instead of lightning, and the first snow.
   Pixel art on the same grid as the rain it replaces. Everything is worked out from the clock. Math.random is never used, so no game dice are touched.
   night(g, W, H, dpr, T, k)  the night's weather, drawn where the rain was. k 0 to 1: how rough the night is
   gust(kind, ms)             a white gust crosses the screen: call it where lightning was called
   sync(season, animate)      put the map in 'summer' or 'winter'. animate plays the first snow
   day gusts start and stop by themselves, and cost nothing in between. ---- */
const WINTER = (() => {
  const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const T0 = {dayGap: 17, dayLen: 4.2, dayK: .3, rise: 900, sweep: 2700, settle: 1500, cell: 2};   // the first snow waits .8 s, so the camera is home before it starts; seconds between day gusts, how long one lasts, how strong; first snow in ms
  const hash = n => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const low = () => { try { return QUALITY.low; } catch (_) { return false; } }, mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
  const S = {season: 'summer', gust: null, last: -1e9, turn: null, cv: null, raf: 0, dayT: 0, band: {}, ms: 0, hook: null}; const hook = (n, d) => { try { S.hook && S.hook(n, d); } catch (_) {} };   // the sound listens (RAIN)
  /* the wind: never still, never the same twice in a row. blown() is how far it has carried things, so flakes speed up and slow down without jumping */
  const wind = t => 1 + .34 * Math.sin(t * .71) + .24 * Math.sin(t * 1.93 + 1), blown = t => t - .34 / .71 * Math.cos(t * .71) - .24 / 1.93 * Math.cos(t * 1.93 + 1);
  const unit = dpr => Math.max(1, Math.round(1.5 * dpr)) / dpr;

  /* flakes in three depths and ribbons of loose snow along the ground. push speeds everything up inside a gust */
  function weather(g, W, H, dpr, T, k, day) {
    const u = unit(dpr), t = T / 1000, D = blown(t), w = wind(t), q = low() ? .5 : 1, A = Math.min(1.25, W * H / 330000), r = v => Math.round(v / u) * u, P = W + 120, C = day ? ['#ffffff', '#f2f6fc', '#e6edf8'] : ['#8fa4d0', '#b4c4e8', '#dfe8fb'];
    const base = g.globalAlpha, lay = (n, sp, col, a, len, seed) => { g.beginPath(); for (let i = 0; i < n; i++) { const s = sp * (.8 + .4 * hash(i + seed)), z = hash(i * 3 + seed) * P + s * D, c = Math.floor(z / P), x = z - c * P - 60, y = (hash(i * 7 + c * 131 + seed) * 1.25 - .25) * H + x * .2 + Math.sin(t * 2.1 + i) * 5, L = Math.max(1, Math.round(len * (.5 + .7 * w) * (.6 + .8 * hash(i * 5 + seed))));
        if (y < -4 || y > H + 4) continue; const X = r(x), Y = r(y), a1 = Math.ceil(L * .6); g.rect(X, Y, a1 * u, u); if (L > 2) g.rect(X - (L - a1) * u, Y - u, (L - a1) * u, u); } g.globalAlpha = base * a; g.fillStyle = col; g.fill(); };
    const n = (day ? .35 + .65 * k : .8 + .9 * k) * q * A;
    lay(Math.round(80 * n), 170, C[0], day ? .3 : .42, 1, 11); lay(Math.round(62 * n), 330, C[1], day ? .42 : .58, 2.6, 501); lay(Math.round(26 * n), 640, C[2], day ? .5 : .66, 7, 907);
    /* ribbons: thin at the head, ragged at the tail, bending as they go */
    const m = Math.round((day ? 3 + 8 * k : 9 + 13 * k) * q * A); g.fillStyle = C[1];
    for (const pass of [0, 1]) { g.beginPath(); for (let i = 0; i < m; i++) { const per = 2.4 + 1.6 * hash(i + 70), z = t / per + hash(i + 40), c = Math.floor(z), f = z - c, y0 = (hash(i * 17 + c * 29) * 1.1 - .1) * H, x0 = hash(i * 23 + c * 7) * W * 1.1 - W * .3, len = (day ? 46 : 80) + (day ? 60 : 110) * hash(i * 5 + c), hd = x0 + f * W * .55 + len * u * .4, vis = Math.sin(f * Math.PI);
        for (let j = 0; j < len; j += 1) { const e = j / len, dens = vis * (1 - e) * 15; if (BAYER[((j + c) & 3) + ((i + (j >> 2)) & 3) * 4] > dens) continue; if ((e < .35) !== !pass) continue; const x = hd - j * u, y = y0 + x * .2 + Math.sin(x * .021 + i * 2 + t * .8) * 7; g.rect(r(x), r(y), u, u); if (!pass && (j & 3) === 1) g.rect(r(x), r(y) + u, u, u); } }
      g.globalAlpha = base * (pass ? .3 : .5); g.fill(); }
    g.globalAlpha = base; }

  /* a wall of blown snow, kept as one picture and slid across: ragged front, long thin tail */
  function band(hU, day) { const key = hU + '|' + day; if (S.band[key]) return S.band[key]; const wU = 260, c = mk(wU, hU), x = c.getContext('2d'), I = x.createImageData(wU, hU), v = I.data, C = day ? [[255, 255, 255], [222, 231, 244]] : [[190, 204, 240], [120, 140, 196]];
    const n = (a, s) => { const i = Math.floor(a), f = a - i, e = f * f * (3 - 2 * f); return hash(i + s) * (1 - e) + hash(i + 1 + s) * e; };
    for (let j = 0; j < hU; j++) { const off = n(j / 26, 5) * 60 + n(j / 7, 900) * 14, st = n(j / 3, 77); for (let i = 0; i < wU; i++) { const d = wU - i - off; if (d < 0) continue; const e = Math.min(1, d / 5) * Math.pow(Math.max(0, 1 - d / (wU - 74)), 1.5) * (.55 + .75 * st * n((i + j * .4) / 19, j >> 2)); if (e * 16 <= BAYER[(j & 3) * 4 + (i & 3)] + .5) continue; const o = (j * wU + i) * 4, p = C[e > .62 ? 0 : 1]; v[o] = p[0]; v[o + 1] = p[1]; v[o + 2] = p[2]; v[o + 3] = 255; } }
    x.putImageData(I, 0, 0); const ks = Object.keys(S.band); if (ks.length > 3) delete S.band[ks[0]]; return S.band[key] = c; }
  function wall(g, W, H, dpr, f, a, day) { const u = unit(dpr), hU = Math.ceil(H / u), c = band(hU, day), w = c.width * u, x = Math.round((f * (W + w) - w) / u) * u, sm = g.imageSmoothingEnabled, ga = g.globalAlpha; g.imageSmoothingEnabled = false; g.globalAlpha = ga * a; g.drawImage(c, x, 0, w, hU * u); g.globalAlpha = ga; g.imageSmoothingEnabled = sm; }

  function night(g, W, H, dpr, T, k) { if (CALM) return; weather(g, W, H, dpr, T, k, false);
    if (S.gust) { const f = (T - S.gust.t) / S.gust.len; if (f >= 1) S.gust = null; else if (f >= 0) wall(g, W, H, dpr, f, S.gust.a, false); } }
  function gust(kind, ms = 0) { const a = {raid: .8, warHit: .62, warrant: .5, war: .42}[kind]; if (CALM || !a || S.season !== 'winter') return false; const t = performance.now() + ms; if (t - S.last < 2600) return false; S.last = t; S.gust = {t: t - 350, a, len: 1500}; return true; }

  /* the layer above the map: used for day gusts and the first snow only, and hidden the rest of the time */
  function layer() { let c = S.cv; if (!c) { c = S.cv = mk(1, 1); c.id = 'wx'; c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:1;pointer-events:none;display:none;image-rendering:pixelated'; (document.getElementById('c') || document.body.firstChild).after(c); }
    const d = Math.min(3, devicePixelRatio || 1), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.style.display = 'block'; return {c, g: c.getContext('2d'), d, W: innerWidth, H: innerHeight}; }
  const hide = () => { if (S.cv) { S.cv.style.display = 'none'; S.cv.style.pointerEvents = 'none'; } };
  const busy = () => { try { return !!UI.nightOn || !G || G.phase !== 'play' || document.hidden || !document.getElementById('gCity').hidden || !document.getElementById('gModal').hidden; } catch (_) { return true; } };
  function dayGust() { clearTimeout(S.dayT); if (S.season !== 'winter' || CALM) return; S.dayT = setTimeout(() => { if (busy() || S.turn || low()) return dayGust(); const t0 = performance.now(), len = T0.dayLen * 1000; let lt = 0; hook('dayGust', {len});
      const f = now => { if (S.turn) return; const k = (now - t0) / len; if (k >= 1 || busy()) { hide(); return dayGust(); } if (now - lt > 38) { lt = now; const L = layer(); L.g.setTransform(1, 0, 0, 1, 0, 0); L.g.clearRect(0, 0, L.c.width, L.c.height); L.g.setTransform(L.d, 0, 0, L.d, 0, 0); L.g.globalAlpha = Math.min(1, 5 * k, 5 * (1 - k)) * .8; weather(L.g, L.W, L.H, L.d, now, T0.dayK, true); L.g.globalAlpha = 1; } S.raf = requestAnimationFrame(f); }; S.raf = requestAnimationFrame(f); }, T0.dayGap * 1000 * (.7 + .6 * hash(performance.now() | 0))); }

  /* the first snow: the picture on screen is held, the winter map loads underneath, and a wall of snow wipes the old one away. A tap skips it */
  function turn(swap, ready, done) {
    const src = document.getElementById('c'), end = () => { if (!S.turn) return; const sk = !!S.turn.skip; S.turn = null; hook('snowEnd', {skipped: sk}); removeEventListener('pointerdown', skip, true); hide(); dayGust(); done && done(); }, skip = e => { e.stopPropagation(); e.preventDefault(); if (S.turn) S.turn.skip = true; };
    const L = layer(), old = mk(src.width, src.height), ox = old.getContext('2d'); ox.drawImage(src, 0, 0); S.turn = {}; hook('snowStart', {rise: T0.rise}); S.cv.style.pointerEvents = 'auto'; addEventListener('pointerdown', skip, true);
    const cs = Math.max(2, Math.round(unit(L.d) * L.d) * T0.cell), nx = Math.ceil(old.width / cs), ny = Math.ceil(old.height / cs), N = nx * ny, at = new Float32Array(N), n2 = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, e = y - j, q = (a, b) => hash(a * 71 + b * 1301); return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - e) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * e; };
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) at[y * nx + x] = x / nx * .7 + n2(x / 16, y / 11) * .17 + n2(x / 5, y / 4) * .05 + BAYER[(y & 3) * 4 + (x & 3)] / 16 * .08;   // when each block turns white: left to right, in drifts
    const ord = new Uint32Array(N).map((_, i) => i).sort((a, b) => at[a] - at[b]); let p = 0, t0 = performance.now(), t1 = 0; swap();
    const f = now => { if (!S.turn) return; const {g, c, d, W, H} = layer(); if (!t1 && now - t0 > T0.rise && (ready() || now - t0 > 6000)) { t1 = now; hook('snowSweep', {sweep: T0.sweep, settle: CALM ? 0 : T0.settle}); } const e = t1 ? (now - t1) / T0.sweep : 0; if (S.turn.skip && ready()) return end();
      const lim = e <= 0 ? -1 : e; while (p < N && at[ord[p]] <= lim) { const i = ord[p++]; ox.clearRect(i % nx * cs, (i / nx | 0) * cs, cs, cs); }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); if (p < N) g.drawImage(old, 0, 0, c.width, c.height); if (!CALM) { g.setTransform(d, 0, 0, d, 0, 0); const up = Math.min(1, (now - t0) / T0.rise), dn = t1 ? Math.max(0, 1 - Math.max(0, now - t1 - T0.sweep) / T0.settle) : 1; g.globalAlpha = Math.min(up, dn); weather(g, W, H, d, now, .55 + .45 * Math.min(1, e * 3), true); if (e > 0 && e < 1.25) wall(g, W, H, d, .1 + e * .86, .85, true); g.globalAlpha = 1; }
      if (t1 && now - t1 > T0.sweep + (CALM ? 0 : T0.settle)) return end(); requestAnimationFrame(f); }; requestAnimationFrame(f); }

  function sync(season, animate) { if (season === S.season || S.turn) return; S.season = season; const CM = window.CityMap, set = () => { try { CM.setStageSource('pixel', {season, palette: UI.nightOn ? 'night' : 'day', name: pixName()}); } catch (e) { console.error(e); } }, on = (() => { try { return mapSrc() === 'pixel' && hasPixel(); } catch (_) { return false; } })();
    if (!on) return dayGust(); if (animate && season === 'winter') setTimeout(() => S.season !== 'winter' ? 0 : turn(set, () => { try { return CM.pixelInfo().season === 'winter' && CM.pixelInfo().ready; } catch (_) { return true; } }, null), 800); else { set(); dayGust(); } }
  return {night, gust, sync, wind, listen(fn) { S.hook = fn; }, T: T0, get on() { return S.season === 'winter'; }, get season() { return S.season; }, get turning() { return !!S.turn; }, preload(list) { list.forEach(u => { const i = new Image(); i.src = u; }); }};
})();
window.WinterArt = WINTER;
/* ---- overcast weather (from the art chat): fine drizzle and drifting mist for towns that rarely see snow, and the change of season.
   Takes the snow's place in its own slot, with the same calls as WINTER, so the game talks to either one the same way:
   night(g, W, H, dpr, T, k)   drizzle and mist over the night map. k 0 to 1: how wet the night is
   gust(kind, ms)              always false: big moments keep the storm, rain and lightning they have today
   sync(season, animate)       'summer' or 'winter' (the late season). animate rolls the first mist across
   In the day a shower passes now and then, and costs nothing in between. Math.random is never used, so no game dice are touched. ---- */
const OVERCAST = (() => {
  const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const T0 = {dayGap: 15, dayLen: 9, dayK: .4, rise: 1000, sweep: 3600, settle: 1600, cell: 2};   // seconds between showers, how long one lasts, how wet; the change of season in ms
  const hash = n => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const low = () => { try { return QUALITY.low; } catch (_) { return false; } }, mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
  const S = {season: 'summer', turn: null, cv: null, raf: 0, dayT: 0, tile: {}, hook: null}, hook = (n, d) => { try { S.hook && S.hook(n, d); } catch (_) {} };
  const wind = t => .5 + .16 * Math.sin(t * .37) + .1 * Math.sin(t * .9 + 1), unit = dpr => Math.max(1, Math.round(1.5 * dpr)) / dpr;
  const n2 = (x, y, w, h, s) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, e = y - j, u = f * f * (3 - 2 * f), v = e * e * (3 - 2 * e), q = (a, b) => hash(((a % w + w) % w) * 71 + ((b % h + h) % h) * 1301 + s); return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; };

  /* mist: one picture that repeats without a seam, long low banks in five even steps */
  const TW = 448, TH = 224;
  function tile(day) { if (S.tile[day]) return S.tile[day]; const c = mk(TW, TH), x = c.getContext('2d'), I = x.createImageData(TW, TH), v = I.data, C = day ? [198, 206, 210] : [96, 110, 138];
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) { const a = n2(i / 112, j / 32, 4, 7, 1) * .58 + n2(i / 37.333, j / 14, 12, 16, 2) * .28 + n2(i / 14, j / 7, 32, 32, 3) * .14, d = Math.max(0, Math.min(1, (a - .44) * 3.1)) * 5, st = Math.floor(d) + ((d % 1) * 16 > BAYER[(j & 3) * 4 + (i & 3)] + .5 ? 1 : 0), o = (j * TW + i) * 4; v[o] = C[0]; v[o + 1] = C[1]; v[o + 2] = C[2]; v[o + 3] = st * 20; }
    x.putImageData(I, 0, 0); return S.tile[day] = c; }
  const cam = () => { const M = window.__map, V = M && M.V; return V ? [-V.x * V.s, V.y * V.s] : [0, 0]; };   // the mist lies on the land: it moves with the map
  function mist(g, W, H, dpr, T, a, day) { const u = unit(dpr), t = T / 1000, c = tile(day), sm = g.imageSmoothingEnabled, ga = g.globalAlpha, [cx, cy] = cam(); g.imageSmoothingEnabled = false;
    for (const [z, sp, al, oy] of low() || !day ? [[1.6, 9, 1, 0]] : [[2, 7, .75, 60], [1.25, 13, .6, 0]]) { const w = Math.round(TW * z) * u, h = Math.round(TH * z) * u, r = v => Math.round(v / u) * u, x0 = r(((cx + t * sp + 5 * Math.sin(t * .2)) % w + w) % w - w), y0 = r(((cy + oy) % h + h) % h - h); g.globalAlpha = Math.min(1, ga * a * al); for (let y = y0; y < H; y += h) for (let x = x0; x < W; x += w) g.drawImage(c, x, y, w, h); }
    g.globalAlpha = ga; g.imageSmoothingEnabled = sm; }

  /* drizzle: short thin strokes in three depths, almost straight down, with a tick where the near ones land */
  function drizzle(g, W, H, dpr, T, k, day) { const u = unit(dpr), t = T / 1000, w = wind(t), q = low() ? .5 : 1, A = Math.min(1.3, W * H / 330000), r = v => Math.round(v / u) * u, base = g.globalAlpha, C = day ? '#dfe6ea' : '#a3b2cc';
    const lay = (n, sp, len, al, seed) => { g.beginPath(); for (let i = 0; i < n; i++) { const s = sp * (.85 + .3 * hash(i + seed)), z = hash(i * 3 + seed) * (H + 60) + s * t, c = Math.floor(z / (H + 60)), y = z - c * (H + 60) - 30, x = hash(i * 7 + c * 131 + seed) * (W + 60) - 30 + y * .10 * (.6 + w), L = len * (.7 + .6 * hash(i * 5 + seed)) | 0, half = Math.ceil(L / 2);
      g.rect(r(x), r(y), u, half * u); g.rect(r(x) - u * (w > .5 ? 1 : 0), r(y) - (L - half) * u, u, (L - half) * u); } g.globalAlpha = base * al; g.fillStyle = C; g.fill(); };
    const n = (.45 + .85 * k) * q * A; lay(Math.round(120 * n), 230, 3, day ? .20 : .22, 11); lay(Math.round(80 * n), 340, 5, day ? .28 : .30, 501); lay(Math.round(26 * n), 480, 8, day ? .34 : .38, 907);
    const m = Math.round(34 * n); g.beginPath(); for (let i = 0; i < m; i++) { const per = .5 + .5 * hash(i + 60), z = t / per + hash(i + 40), c = Math.floor(z), f = z - c; if (f > .36) continue; const x = r(hash(i * 23 + c * 7) * W), y = r(hash(i * 17 + c * 29) * H); if (f < .15) g.rect(x, y, u, u); else { g.rect(x - u, y - u, u, u); g.rect(x + u, y - u, u, u); } } g.globalAlpha = base * (day ? .4 : .45); g.fillStyle = C; g.fill(); g.globalAlpha = base; }

  function night(g, W, H, dpr, T, k) { mist(g, W, H, dpr, CALM ? 0 : T, .85, 0); if (!CALM) drizzle(g, W, H, dpr, T, k, 0); }
  const gust = () => false;

  /* the layer above the map: only for day showers and the change of season */
  function layer() { let c = S.cv; if (!c) { c = S.cv = mk(1, 1); c.id = 'wx'; c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:1;pointer-events:none;display:none;image-rendering:pixelated'; (document.getElementById('c') || document.body.firstChild).after(c); }
    const d = Math.min(3, devicePixelRatio || 1), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.style.display = 'block'; return {c, g: c.getContext('2d'), d, W: innerWidth, H: innerHeight}; }
  const clear = L => { L.g.setTransform(1, 0, 0, 1, 0, 0); L.g.clearRect(0, 0, L.c.width, L.c.height); L.g.setTransform(L.d, 0, 0, L.d, 0, 0); };
  const hide = () => { if (S.cv) { S.cv.style.display = 'none'; S.cv.style.pointerEvents = 'none'; } };
  const busy = () => { try { return !!UI.nightOn || !G || G.phase !== 'play' || document.hidden || !document.getElementById('gCity').hidden || !document.getElementById('gModal').hidden; } catch (_) { return true; } };
  function shower(first) { clearTimeout(S.dayT); if (S.season !== 'winter' || CALM) return; S.dayT = setTimeout(() => { if (busy() || S.turn || low()) return shower(); const t0 = performance.now(), len = T0.dayLen * 1000; let lt = 0; hook('dayGust', {len});
      const f = now => { if (S.turn) return; const k = (now - t0) / len; if (k >= 1 || busy()) { hide(); return shower(); } if (now - lt > 38) { lt = now; const L = layer(); clear(L); L.g.globalAlpha = Math.min(1, 4 * k, 4 * (1 - k)); mist(L.g, L.W, L.H, L.d, now, .7, 1); drizzle(L.g, L.W, L.H, L.d, now, T0.dayK, 1); L.g.globalAlpha = 1; } S.raf = requestAnimationFrame(f); }; S.raf = requestAnimationFrame(f); }, first ? 1500 : T0.dayGap * 1000 * (.7 + .6 * hash(performance.now() | 0))); }

  /* the change of season: the picture on screen is held, the overcast map loads underneath, and a bank of mist rolls over and takes the colour with it. A tap skips it */
  function turn(swap, ready, done) {
    const src = document.getElementById('c'), end = () => { if (!S.turn) return; const sk = !!S.turn.skip; S.turn = null; hook('snowEnd', {skipped: sk}); removeEventListener('pointerdown', skip, true); hide(); shower(); done && done(); }, skip = e => { e.stopPropagation(); e.preventDefault(); if (S.turn) S.turn.skip = true; };
    const L = layer(), old = mk(src.width, src.height), ox = old.getContext('2d'); ox.drawImage(src, 0, 0); S.turn = {}; hook('snowStart', {rise: T0.rise}); S.cv.style.pointerEvents = 'auto'; addEventListener('pointerdown', skip, true);
    const cs = Math.max(2, Math.round(unit(L.d) * L.d) * T0.cell), nx = Math.ceil(old.width / cs), ny = Math.ceil(old.height / cs), N = nx * ny, at = new Float32Array(N);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) at[y * nx + x] = x / nx * .62 + n2(x / 34, y / 13, 1e4, 1e4, 5) * .24 + hash(y * nx + x) * .14;   // when each block turns: left to right, soft at the edge
    const ord = new Uint32Array(N).map((_, i) => i).sort((a, b) => at[a] - at[b]); let p = 0, t0 = performance.now(), t1 = 0; swap();
    const f = now => { if (!S.turn) return; const A = layer(), {g, c, d, W, H} = A; if (!t1 && now - t0 > T0.rise && (ready() || now - t0 > 6000)) { t1 = now; hook('snowSweep', {sweep: T0.sweep, settle: CALM ? 0 : T0.settle}); } const e = t1 ? (now - t1) / T0.sweep : 0; if (S.turn.skip && ready()) return end();
      while (p < N && at[ord[p]] <= (e <= 0 ? -1 : e)) { const i = ord[p++]; ox.clearRect(i % nx * cs, (i / nx | 0) * cs, cs, cs); }
      clear(A); g.setTransform(1, 0, 0, 1, 0, 0); if (p < N) g.drawImage(old, 0, 0, c.width, c.height); g.setTransform(d, 0, 0, d, 0, 0);
      if (!CALM) { const up = Math.min(1, (now - t0) / T0.rise), dn = t1 ? Math.max(0, 1 - Math.max(0, now - t1 - T0.sweep * .8) / (T0.settle + T0.sweep * .2)) : 1, a = Math.min(up, dn); g.globalAlpha = a; mist(g, W, H, d, now * 1.8, 1.25, 1); drizzle(g, W, H, d, now, .3 + .5 * Math.min(1, e), 1); g.globalAlpha = 1; }
      if (t1 && now - t1 > T0.sweep + (CALM ? 0 : T0.settle)) return end(); requestAnimationFrame(f); }; requestAnimationFrame(f); }

  function sync(season, animate) { if (season === S.season || S.turn) return; S.season = season; const CM = window.CityMap, set = () => { try { CM.setStageSource('pixel', {season, palette: UI.nightOn ? 'night' : 'day', name: pixName()}); } catch (e) { console.error(e); } }, on = (() => { try { return mapSrc() === 'pixel' && hasPixel(); } catch (_) { return false; } })();
    if (!on) return shower(); if (animate && season === 'winter') setTimeout(() => S.season !== 'winter' ? 0 : turn(set, () => { try { return CM.pixelInfo().season === 'winter' && CM.pixelInfo().ready; } catch (_) { return true; } }, null), 800); else { set(); shower(true); } }
  return {kind: 'overcast', night, gust, sync, wind, shower: () => shower(true), listen(fn) { S.hook = fn; }, T: T0, get on() { return S.season === 'winter'; }, get season() { return S.season; }, get turning() { return !!S.turn; }, preload(list) { list.forEach(u => { const i = new Image(); i.src = u; }); }};
})();
window.WinterArt = CITY.late === 'overcast' ? OVERCAST : WINTER;   // what the late season brings in this city (city.json "late")
/* ---- night art (from the art chat): the night and the turf wars, drawn on the map's own pixel grid.
   Overview: lights come on around each operation, windows flicker, traffic runs the main roads, the river glints, it rains, lightning follows the thunder.
   Street level: a turf war is two crews meeting at a junction. No weapons and nobody hurt: a scuffle in a dust cloud, then one side backs off.
   Everything is worked out from the clock, so it costs nothing between frames. Switch: NA.on (menu: Night art). ---- */
const NA = (() => {
  const COL = {cartel: [[134, 220, 196], [49, 151, 135], [23, 84, 79]], family: [[224, 112, 104], [163, 44, 62], [90, 21, 34]], bikers: [[255, 176, 102], [224, 112, 28], [122, 52, 8]],
    set: [[201, 160, 255], [138, 79, 208], [67, 32, 110]], prairies: [[255, 240, 138], [230, 194, 30], [125, 100, 8]], syndicate: [[255, 255, 255], [212, 219, 230], [67, 75, 92]]};
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches;
  const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`, hash = n => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  let on = true; try { on = localStorage.getItem('dt_nightart') !== '0'; } catch (_) {}
  const P = {name: null, ok: false}, S = {flash: null, lastFlash: -1e9, cars: null, lit: null, sig: ''};
  const live = () => on && mapSrc() === 'pixel' && hasPixel() && !window.CityMap?.getStageSource?.()?.fellBack;

  /* the district picture, read once per district: day, night and which neighbourhood each pixel belongs to */
  async function load() {
    const season = window.WinterArt?.on ? 'winter' : 'summer', name = DIST + season; if (P.name === name) return; P.name = name; P.ok = false; S.lit = null; S.sig = ''; S.cars = null; const base = `pixel/${DIST}/`, art = season === 'winter' ? 'pixel/winter/both/' : base;
    try { const man = await (await fetch(CITY.manifest(DIST, season))).json(), L = man.levels.find(l => l.kind === 'district' && l.dk === (man.dk || 'downtown')), url = f => man.files?.[f] || (f.endsWith('_nb.png') ? base : art) + f;   // a new city's manifest names its files
      const px = async f => { const b = await createImageBitmap(await (await fetch(url(f))).blob(), {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}), c = mk(b.width, b.height), x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(b, 0, 0); b.close(); return x.getImageData(0, 0, c.width, c.height); };
      const [d, n, id] = await Promise.all([px(L.f + '_day.png'), px(L.f + '_night.png'), px(L.f + '_nb.png')]); if (P.name !== name) return;
      const w = d.width, h = d.height, D8 = d.data, N8 = n.data, I8 = id.data, road = new Uint8Array(w * h); Object.assign(P, {w, h, mx0: man.x0, my1: man.y1, mpp: L.mpp, x0: L.x0 ?? man.x0, y1: L.y1 ?? man.y1, D8, N8, I8});
      const main = roads(); for (const r of main) for (let q = 0; q < r.L; q += L.mpp / 1000) { const a = at(r, q), x = Math.floor((a.x - P.x0) * 1000 / L.mpp), y = Math.floor((P.y1 - a.y) * 1000 / L.mpp); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (x + i >= 0 && y + j >= 0 && x + i < w && y + j < h) road[(y + j) * w + x + i] = 1; }
      /* the night's shade, pixel by pixel: windows and street lamps keep their light, fields sink, the rest of the city almost disappears */
      const gc = mk(w, h), gx = gc.getContext('2d'), G0 = gx.createImageData(w, h), g8 = G0.data; P.win = []; P.wat = [];
      for (let i = 0; i < w * h; i++) { const o = i * 4, ins = I8[o] > 0, r = D8[o], gg = D8[o + 1], b = D8[o + 2], nr = N8[o], nb = N8[o + 2], bright = Math.max(nr, N8[o + 1], nb) > 150;
        const field = ins && gg > r && gg > b && gg > 70; g8[o] = 3; g8[o + 1] = 5; g8[o + 2] = 18; g8[o + 3] = bright ? 0 : !ins ? 170 : field ? 120 : (nr + N8[o + 1] + nb > 210) ? 95 : 52;
        if (ins && bright && !road[i]) P.win.push(i); if (b > 90 && b > r * 1.6 && nb > nr * 1.6) P.wat.push(i); }
      { const q = 16, cw = Math.ceil(w / q), ch = Math.ceil(h / q), n = new Uint8Array(cw * ch), d8 = [];   // open country has no windows: it sinks into the dark, softly, so the built-up streets carry the picture
        for (const i of P.win) n[(i / w / q | 0) * cw + (i % w / q | 0)]++; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let k = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && y + b >= 0 && x + a < cw && y + b < ch) k += n[(y + b) * cw + x + a]; d8.push(Math.max(0, 1 - k / 9)); }
        const f = (x, y) => d8[Math.max(0, Math.min(ch - 1, y)) * cw + Math.max(0, Math.min(cw - 1, x))];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; if (!I8[o] || !g8[o + 3]) continue; const u = x / q - .5, v = y / q - .5, a = Math.floor(u), b = Math.floor(v), c = u - a, e = v - b, k = (f(a, b) * (1 - c) + f(a + 1, b) * c) * (1 - e) + (f(a, b + 1) * (1 - c) + f(a + 1, b + 1) * c) * e; g8[o + 3] += Math.round((178 - g8[o + 3]) * k * .9); } }
      gx.putImageData(G0, 0, 0); P.grade = gc; P.ok = true; P.out = null; P.turf = null; EDGE.clear(); window.CityMap?.invalidate?.(); } catch (e) { console.error('night art', e); P.ok = false; } }

  /* main roads, for traffic */
  const roads = () => { if (S.cars && S.cars.name === DIST) return S.cars.r; const r = []; try { for (const q of window.CityMap.roads({stage: true, classes: ['h', 'a']})) { const p = q.pts, a = [0]; let L = 0; for (let i = 2; i < p.length; i += 2) { L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); a.push(L); } if (L > .8) r.push({p, a, L}); } } catch (_) {} S.cars = {name: DIST, r: r.sort((a, b) => b.L - a.L).slice(0, 28)}; return S.cars.r; };
  const at = (r, d) => { let i = 1; while (i < r.a.length - 1 && r.a[i] < d) i++; const f = (d - r.a[i - 1]) / Math.max(1e-9, r.a[i] - r.a[i - 1]), j = i * 2, x = r.p[j - 2], y = r.p[j - 1], dx = r.p[j] - x, dy = r.p[j + 1] - y; return {x: x + dx * f, y: y + dy * f, a: Math.atan2(dy, dx)}; };

  /* the picture on screen now: art pixel size in CSS px, and helpers that keep every dot on its grid */
  function grid(m, g) { const lv = window.CityMap?.pixelInfo?.()?.level, det = lv === 'L0' || lv === 'L1', mpp = lv === 'L0' ? 5 : det ? 10 : P.mpp, dpr = Math.abs(g.getTransform().a) || 1, ps = Math.max(1, Math.round(m.s * mpp / 1000 * dpr)) / dpr; return {det, ps, dpr, mpp, near: lv === 'L0', r: v => Math.round(v * dpr) / dpr}; }
  const HALO = {};
  function halo(col, R) {   // a stepped, dithered pool of light, R art pixels wide each way
    const k = col + R; if (HALO[k]) return HALO[k]; const c = mk(2 * R + 1, 2 * R + 1), x = c.getContext('2d'), I = x.createImageData(c.width, c.height), v = I.data, rgb = col.split(',').map(Number);
    for (let y = -R; y <= R; y++) for (let q = -R; q <= R; q++) { const d = Math.hypot(q, y) / R; if (d >= 1) continue; const o = ((y + R) * c.width + q + R) * 4, l = (1 - d) * 5, st = Math.floor(l) + ((l % 1) * 16 > BAYER[(y & 3) * 4 + (q & 3)] ? 1 : 0); v[o] = rgb[0]; v[o + 1] = rgb[1]; v[o + 2] = rgb[2]; v[o + 3] = st * 30; }
    x.putImageData(I, 0, 0); return HALO[k] = c; }
  function stamp(g, c, x, y, ps, gr, a = 1, op) { const w = c.width * ps, h = c.height * ps, sm = g.imageSmoothingEnabled, ga = g.globalAlpha; g.imageSmoothingEnabled = false; g.globalAlpha = ga * a; if (op) g.globalCompositeOperation = op; g.drawImage(c, gr.r(x - w / 2), gr.r(y - h / 2), w, h); g.globalCompositeOperation = 'source-over'; g.imageSmoothingEnabled = sm; g.globalAlpha = ga; }

  /* lights on: each operation's own blocks, in the day's colours by lamplight; the rival's in its gang colour. They come on one by one */
  function litPic(ps) {   // ps: CSS px per art pixel, so a pool is the same size on screen in every district
    const t = performance.now() - (UI.nightT0 || 0), L = [], step = CALM ? 1e9 : 1;
    Object.values(G.ops).forEach((o, i) => L.push([o.site, (25 + 7 * (o.lvl || 1)) / ps, 0, i])); Object.values(G.rops || {}).forEach((o, i) => L.push([o.site, (19 + 5 * (o.lvl || 1)) / ps, 1, i + .5]));
    const q = L.map(l => { const k = Math.max(0, Math.min(1, (t * step - 900 - l[3] * 190) / 520)); return [l[0], Math.round(l[1] * (1 - (1 - k) * (1 - k))), l[2]]; }).filter(l => l[1] > 1), sig = DIST + G.rival + q.join('|');
    if (sig === S.sig && S.lit) return S.lit; S.sig = sig; const {w, h, D8, N8} = P, c = S.lit || mk(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d'), I = x.createImageData(w, h), v = I.data, T = (COL[G.rival] || COL.family)[1];
    for (const [sid, R, them] of q) { const st = SITES[sid]; if (!st) continue; const cx = Math.floor((st.x / 1000 - P.x0) * 1000 / P.mpp), cy = Math.floor((P.y1 - st.y / 1000) * 1000 / P.mpp);
      for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++) for (let z = Math.max(0, cx - R); z <= Math.min(w - 1, cx + R); z++) { const d = Math.hypot(z - cx, y - cy) / R; if (d > 1 || (d > .5 && (d - .5) * 32 > BAYER[(y & 3) * 4 + (z & 3)] + .5)) continue;
        const o = (y * w + z) * 4, r = D8[o], gg = D8[o + 1], b = D8[o + 2]; let e; if (them) { const l = (r + gg + b) / 540; e = [N8[o] * .6 + T[0] * l, N8[o + 1] * .6 + T[1] * l, N8[o + 2] * .6 + T[2] * l]; }
        else e = gg > r && gg > b ? [N8[o] + r * .3, N8[o + 1] + gg * .3, N8[o + 2] + b * .12] : b > r * 1.4 ? [N8[o] * 1.2 + 14, N8[o + 1] * 1.2 + 12, N8[o + 2] * 1.2] : [N8[o] * .35 + r * .9, N8[o + 1] * .35 + gg * .72, N8[o + 2] * .35 + b * .48];
        if (v[o + 3] && them) continue; v[o] = e[0]; v[o + 1] = e[1]; v[o + 2] = e[2]; v[o + 3] = 255; } }
    x.putImageData(I, 0, 0); return S.lit = c; }

  /* under the icons: shade, lights, windows, river, traffic, rain */
  function night(g, m, nk) {
    const {X, Y, s, W, H} = m; load(); const gr = grid(m, g), T = performance.now(); if (!P.ok) { g.fillStyle = `rgba(4,9,30,${.35 * nk})`; g.fillRect(0, 0, W, H); return; }
    g.save(); g.imageSmoothingEnabled = false;
    if (!gr.det) { const ps = s * P.mpp / 1000, x = gr.r(X(P.x0)), y = gr.r(Y(P.y1)), w = P.w * ps, h = P.h * ps, dot = (i, c) => { const px = x + (i % P.w) * ps, py = y + (i / P.w | 0) * ps; if (px < -ps || py < -ps || px > W || py > H) return; g.fillStyle = c; g.fillRect(gr.r(px), gr.r(py), gr.ps, gr.ps); };
      g.globalAlpha = nk; g.fillStyle = 'rgba(3,5,18,.667)'; const xe = Math.min(W, x + w), ye = Math.min(H, y + h), y0 = Math.max(0, y); if (x > 0) g.fillRect(0, 0, x, H); if (xe < W) g.fillRect(xe, 0, W - xe, H); if (y > 0) g.fillRect(Math.max(0, x), 0, xe - Math.max(0, x), y); if (ye < H) g.fillRect(Math.max(0, x), ye, xe - Math.max(0, x), H - ye);
      g.drawImage(P.grade, x, y, w, h); g.drawImage(litPic(ps), x, y, w, h);
      if (!QUALITY.low && !CALM) { const n = Math.min(P.win.length, 420), k = P.win.length / n; for (let i = 0; i < n; i++) { const e = 2600 + 9000 * hash(i), u = hash(i * 31 + Math.floor(T / e + hash(i + 7))); if (u < .22) dot(P.win[i * k | 0], '#1c2036'); else if (u > .86) dot(P.win[i * k | 0], '#ffd27a'); }
        for (let i = 0; i < 46; i++) { const e = Math.floor(T / 700 + hash(i)); dot(P.wat[hash(i * 131 + e) * P.wat.length | 0] || 0, i & 1 ? '#3f5f94' : '#2f4a7a'); } } }
    else { g.fillStyle = `rgba(4,8,28,${.2 * nk})`; g.fillRect(0, 0, W, H); }
    g.globalAlpha = nk;
    if (!CALM) traffic(g, m, gr, T);
    { const R = gr.det ? (gr.near ? 46 : 30) : Math.round(46 / gr.ps), warm = halo('255,178,92', R), them = halo((COL[G.rival] || COL.family)[1].join(), R), fl = .92 + .08 * Math.sin(T / 210), t = T - (UI.nightT0 || 0);
      Object.values(G.ops).forEach((o, i) => { const q = SITES[o.site]; if (q && (CALM || t > 1100 + i * 190)) stamp(g, warm, X(q.x / 1000), Y(q.y / 1000), gr.ps, gr, (gr.det ? .55 : .34) * fl, 'lighter'); });
      Object.values(G.rops || {}).forEach((o, i) => { const q = SITES[o.site]; if (q && (CALM || t > 1200 + i * 190)) stamp(g, them, X(q.x / 1000), Y(q.y / 1000), gr.ps, gr, gr.det ? .5 : .34, 'lighter'); }); }
    if (!CALM) { if (window.WinterArt?.on) { let k = .5; try { k = RAIN.debug.nightLvl || .5; } catch (_) {} window.WinterArt.night(g, W, H, gr.dpr, T, k); } else rain(g, W, H, gr, T); }
    if (S.flash && !CALM) { const k = (T - S.flash.t) / 620; if (k >= 1) S.flash = null; else if (k >= 0) { g.globalAlpha = S.flash.a * (1 - k) * (1 - k) * nk; g.fillStyle = '#9fb2ff'; g.fillRect(0, 0, W, H); } }
    g.restore(); }
  function traffic(g, m, gr, T) {
    const px = gr.det ? gr.ps : gr.r(Math.max(gr.ps, 1.3)), V = gr.det ? .1 : .2;
    roads().forEach((r, n) => { const N = Math.max(1, Math.min(5, Math.round(r.L / 1.5))); for (let c = 0; c < N; c++) { const back = c & 1, d0 = ((T / 1000 * V * (.8 + .4 * hash(n * 9 + c)) + hash(n * 17 + c * 3) * r.L * 7) % r.L), d = back ? r.L - d0 : d0, q = at(r, d), a = q.a + (back ? Math.PI : 0), x = m.X(q.x), y = m.Y(q.y); if (x < -9 || y < -9 || x > m.W + 9 || y > m.H + 9) continue;
      const ux = Math.cos(a), uy = -Math.sin(a), ed = Math.min(1, 5 * Math.min(d0, r.L - d0)), put = (k, c, o = 1) => { g.globalAlpha = o * ed; g.fillStyle = c; g.fillRect(gr.r(x + ux * k * px), gr.r(y + uy * k * px), px, px); };
      if (gr.det) { const car = carPic(a, [58, 62, 84]); g.globalAlpha = ed; stamp(g, car, x, y, px, gr); for (let z = 9; z < 17; z++) put(z, '#ffe9b0', .6 - .033 * z); }
      else { g.globalAlpha = .22 * ed; g.fillStyle = '#ffd890'; g.fillRect(gr.r(x + ux * px - px), gr.r(y + uy * px - px), 3 * px, 3 * px); put(1, '#fffbe8'); put(0, '#ffd894', .8); put(-1, '#ff4a3d'); } } }); g.globalAlpha = 1; }
  function rain(g, W, H, gr, T) {
    let x = .5; try { const d = RAIN.debug; if (d.x > 0) x = d.x; else if (d.nightLvl) x = d.nightLvl; } catch (_) {} const u = Math.round(1.5 * gr.dpr) / gr.dpr, n = Math.round((QUALITY.low ? 22 : 46) + (QUALITY.low ? 25 : 95) * x);
    for (let i = 0; i < n; i++) { const sp = 520 + 260 * hash(i), k = T / sp + hash(i + 99) * 50, c = Math.floor(k), f = k - c, x0 = hash(i * 7 + c * 13) * (W + 60), y1 = (.12 + .95 * hash(i * 3 + c * 29)) * H, y = y1 - (1 - f) * 210, a = .16 + .2 * hash(i + 5);
      if (f < .9) { g.fillStyle = css([150, 172, 220], a); const xx = gr.r(x0 - f * 34), yy = gr.r(y); g.fillRect(xx, yy, u, u * 3); g.fillRect(gr.r(xx - u), yy + 3 * u, u, u * 2); }
      else { g.fillStyle = css([150, 172, 220], a * .8); const xx = gr.r(x0 - 34), yy = gr.r(y1 + 5 * u); g.fillRect(xx - u, yy - u, u, u); g.fillRect(xx + u, yy - u, u, u); } } }
  function flash(kind, ms) { if (!on || CALM || !UI.nightOn) return; const a = {raid: .3, warHit: .2, warrant: .16, war: .1}[kind]; if (!a) return; const t = performance.now() + (ms || 0); if (t - S.lastFlash < 2600) return; S.lastFlash = t; S.flash = {t, a}; }

  /* ---- the clash, at street level ---- */
  const FIG = {   // k edge, m jacket, h highlight, d fold, s face in shadow, p trousers, b shoes; drawn facing right
    a: ['..kkkk..', '.kmhhhk.', '.kmsssk.', '.kdmssk.', '..kmmk..', '.kmmhmk.', 'kmkdmkmk', '.k.kmk.k', '..kppk..', '.kpkkpk.', 'kbk..kbk'],
    b: ['........', '..kkkk..', '.kmhhhk.', '.kmsssk.', '.kdmssk.', '.kmmmk..', '.kmmhmk.', '.kdmmkk.', '..kppk..', '..kppk..', '..kbbk..'],
    c: ['..kkkk..', '.kmhhhk.', '.kmsssk.', '.kdmssk.', '..kmmkkk', '.kmmhmmk', '.kdmmkk.', '..kmmk..', '..kppk..', '.kpkkpk.', '.kbk.kbk'],
    d: ['k.kkkk.k', 'mkmhhhkm', 'mkmsssk.', 'kmkmsskm', '.kmmmmmk', '..kmhmk.', '..kdmk..', '..kmmk..', '..kppk..', '..kppk..', '..kbbk..']}, FP = {};
  function fig(gang, f, flip, dark) { const k = gang + f + flip + dark; if (FP[k]) return FP[k]; const C = COL[gang] || COL.cartel, c = mk(8, 11), x = c.getContext('2d'), pal = {k: [7, 7, 12], m: dark ? [52, 54, 72] : C[1], h: C[0], d: dark ? [34, 35, 50] : C[2], s: [30, 24, 34], p: [44, 46, 66], b: [196, 186, 164]};
    FIG[f].forEach((r, y) => [...r].forEach((q, i) => { if (q === '.') return; x.fillStyle = css(pal[q]); x.fillRect(flip ? 7 - i : i, y, 1, 1); })); return FP[k] = c; }
  const CP = {};
  function carPic(a, body) { const n = Math.round(a / (Math.PI / 12)), k = ((n % 24) + 24) % 24 + body.join(); if (CP[k]) return CP[k]; const c = mk(17, 17), x = c.getContext('2d'), A = n * Math.PI / 12, ca = Math.cos(A), sa = -Math.sin(A);
    for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const u = i * ca + j * sa, v = -i * sa + j * ca, U = Math.abs(u), W2 = Math.abs(v); if (U > 7.6 || W2 > 3.6 || (U > 6.6 && W2 > 2.6)) continue;
      const hi = body.map(q => Math.min(255, q * 1.45 + 14 | 0)); x.fillStyle = U > 6.6 || W2 > 2.6 ? '#07070c' : u > 5.4 ? (W2 > 1 ? '#fff2c4' : css(body)) : u < -5.4 ? (W2 > 1 ? '#ff4a3d' : css(body)) : u > 1.4 && u < 2.9 ? '#141a30' : u < -3 && u > -4.2 ? '#141a30' : u > -3 && u < 1.4 ? css(W2 > 1.6 ? body : hi) : css(body); x.fillRect(i + 8, j + 8, 1, 1); }
    return CP[k] = c; }
  const PUFF = {};
  function puff(r, t) {   // a ball of dust: ragged at the rim, lit from above; no outline, so the balls melt into one cloud
    const k = r + '|' + t; if (PUFF[k]) return PUFF[k]; const c = mk(2 * r + 1, 2 * r + 1), x = c.getContext('2d'), C = [['#b3a8b8', '#8a8196', '#625b74'], ['#c4b6a8', '#988b8a', '#6d6370']][t];
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const d = Math.hypot(i, j) / (r + .4); if (d > 1 || (d > .62 && (d - .62) * 42 > BAYER[(j & 3) * 4 + (i & 3)])) continue; x.fillStyle = j + i * .5 < -r * .25 ? C[0] : j - i * .3 > r * .35 ? C[2] : C[1]; x.fillRect(i + r, j + r, 1, 1); } return PUFF[k] = c; }
  const STREET_S = () => 500 * (UI.auto || 1);
  const can = () => live() && !!window.CityMap?.pixelInfo;
  function plan(W, share, big) {   // share: the attackers' part of the two totals, which sets how many turn up   // both crews come in along real streets, from opposite sides of the junction
    const {meet: M, u} = W, side = sg => [0, .7, -.7].map(a => { const c = Math.cos(a), s = Math.sin(a), x = M.x + sg * (u.x * c - u.y * s) * .5, y = M.y + sg * (u.x * s + u.y * c) * .5; let p = null; try { p = route(x, y, M.x, M.y); } catch (_) {} if (!p || p.length < 2) p = [[x, y], [M.x, M.y]]; let L = 0; const a2 = [0]; for (let i = 1; i < p.length; i++) { L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); a2.push(L); } return {p: p.flat(), a: a2, L}; });
    const n = q => Math.max(3, Math.min(big ? 9 : 7, Math.round((big ? 4 : 3) + (big ? 8 : 6) * q))); return {A: side(-1), D: side(1), nA: n(share), nD: n(1 - share), M}; }
  function clash(g, m, f, tn) {
    const W = f.war, C = f.street, k = Math.max(0, Math.min(1, (tn - f.t0) / f.dur)), gr = grid(m, g), ps = m.s * .005, mine = G.gang, them = G.rival, gA = f.who === 'me' ? mine : them, gD = f.who === 'me' ? them : mine, aw = f.who === 'me' ? f.win : !f.win;
    const X = m.X(C.M.x), Y = m.Y(C.M.y), ap = Math.min(1, k / .36), cl = k > .44 && k < .8, over = k >= .8, ov = Math.max(0, (k - .8) / .2), fa = tn < f.t0 ? 0 : k > .97 ? (1 - k) / .03 : 1, beat = Math.floor(tn / 95), R = [];
    const share = aw ? 1 : -1, tug = cl ? Math.sin((k - .44) * 26) * 4 + share * (k - .44) * 26 : 0, ux = W.u.x, uy = -W.u.y, cx = X + ux * tug * ps, cy = Y + uy * tug * ps;
    g.save(); g.imageSmoothingEnabled = false; g.globalAlpha = fa;
    stamp(g, halo('255,196,120', 40), X, Y, gr.ps, gr, UI.nightOn ? .75 : .3, 'lighter');
    if (over) stamp(g, halo((COL[aw ? gA : gD])[1].join(), 60), cx, cy, gr.ps * (.4 + .6 * Math.min(1, ov * 2.5)), gr, .9 * (1 - ov * .5), 'lighter');
    const crew = (P3, n, gang, sg, win) => {
      { const p = P3[0], e = 1 - (1 - ap) * (1 - ap), stop = .17, d = Math.max(0, p.L - (.62 - (.62 - stop) * e)), gone = over && !win ? ov * ov * .5 : 0, q = at(p, Math.max(0, d - gone)), x = m.X(q.x), y = m.Y(q.y), hx = Math.cos(q.a), hy = -Math.sin(q.a);   // the crew's car pulls up with its lights on
        R.push({y: y - 6 * ps, d: () => { stamp(g, carPic(q.a, COL[gang][2].map(v => v * .8 + 26 | 0)), x, y, gr.ps, gr); if (UI.nightOn || k < 2) { for (let z = 7; z < 22; z++) for (let w = -(z - 5) / 5 | 0; w <= (z - 5) / 5; w++) { if ((z + w) & 1) continue; g.globalAlpha = fa * (.62 - z * .022); g.fillStyle = '#ffeab4'; g.fillRect(gr.r(x + (hx * z - hy * w) * ps), gr.r(y + (hy * z + hx * w) * ps), gr.ps, gr.ps); } g.globalAlpha = fa; } }}); }
      for (let i = 0; i < n; i++) { const p = P3[i % 3], h1 = hash(i * 5 + (sg > 0 ? 3 : 77)), h2 = hash(i * 11 + (sg > 0 ? 8 : 41)), an = Math.atan2(uy, ux) + (sg > 0 ? 0 : Math.PI) + (n > 1 ? (i / (n - 1) - .5) * 2.3 : 0), rr = 15 + 6 * h1;   // where this one stands when the sides face off
        const sx = X + Math.cos(an) * rr * ps, sy = Y + Math.sin(an) * rr * ps, lag = .3 * h2, e = Math.max(0, Math.min(1, (ap - lag * .5) / (1 - lag * .5))); let x, y, fr = 'c', flip = sg > 0, hop = 0;
        if (e < 1) { const d = p.L - .46 * (1 - e) - .07, q = at(p, Math.max(0, d)), t = Math.max(0, (e - .72) / .28); x = m.X(q.x) * (1 - t) + sx * t; y = m.Y(q.y) * (1 - t) + sy * t; fr = (Math.floor(tn / 120 + i) & 1) ? 'a' : 'b'; }
        else if (k < .44) { x = sx; y = sy; hop = (Math.floor(tn / 150 + i * 1.7) % 4) === 0 ? 1 : 0; }
        else if (cl) { const w = Math.sin(tn / (170 + 60 * h1) + i * 2.1), r = 11 + 7 * w; x = cx + Math.cos(an) * r * ps * 1.15; y = cy + Math.sin(an) * r * ps * .85; fr = w > .2 ? 'c' : 'a'; hop = w < -.4 ? 1 : 0; }
        else if (win) { const t = Math.min(1, ov * 4), r = 12 + 6 * h1; x = cx + Math.cos(an) * r * ps + (Math.cos(an + 1.4) * 4 * ps) * t; y = cy + Math.sin(an) * r * ps; fr = Math.floor(tn / 260 + i) % 3 ? 'd' : 'c'; hop = Math.floor(tn / 130 + i * 2) % 4 === 0 ? 2 : 0; }
        else { const t = Math.min(1, ov * 1.15), d = .04 + t * .5, q = at(p, Math.max(0, p.L - d)), b = Math.min(1, t * 5); x = (cx + Math.cos(an) * 14 * ps) * (1 - b) + m.X(q.x) * b; y = (cy + Math.sin(an) * 14 * ps) * (1 - b) + m.Y(q.y) * b; flip = !flip; fr = (Math.floor(tn / 95 + i) & 1) ? 'a' : 'b'; }
        x += (h2 - .5) * 7 * ps * (e < 1 ? 1 : 0); const pic = fig(gang, fr, flip ? 1 : 0, i % 3 === 1 ? 1 : 0);
        R.push({y, d: () => { g.fillStyle = 'rgba(4,4,12,.45)'; g.fillRect(gr.r(x - 3 * ps), gr.r(y + 4 * ps), 6 * gr.ps, 2 * gr.ps); stamp(g, pic, x, y - hop * ps, gr.ps, gr); }}); } };
    crew(C.A, C.nA, gA, -1, aw); crew(C.D, C.nD, gD, 1, !aw);
    if (k > .43 && k < .9) { const z = k < .5 ? (k - .43) / .07 : k > .8 ? 1 - (k - .8) / .1 : 1, N = C.big ? 15 : 11;   // the scuffle: a rolling cloud of dust, with flashes
      for (let i = 0; i < N; i++) { const bt = Math.floor(tn / (150 + 70 * hash(i)) + i), a = hash(i * 3 + bt * 7) * 6.28, r = Math.sqrt(hash(i + bt * 5)) * (C.big ? 15 : 12) * z, q = Math.max(1, Math.round((3 + 4 * hash(i * 9 + bt)) * z)), x = cx + Math.cos(a) * r * ps * 1.2, y = cy + Math.sin(a) * r * ps * .75; R.push({y: y + 3 * ps, d: () => stamp(g, puff(q, i & 1), x, y, gr.ps, gr, .82)}); }
      if (cl) for (let i = 0; i < 3; i++) { const bt = beat - i * 2, a = hash(bt >> 1) * 6.28 + i * 2.2, r = (9 + 8 * hash((bt >> 1) + i * 17)) * ps, x = gr.r(cx + Math.cos(a) * r), y = gr.r(cy + Math.sin(a) * r * .8), q = (bt & 1) ? 3 : 2; R.push({y: 1e6, d: () => { g.fillStyle = i ? '#ffe28a' : '#ffffff'; for (let j = -q; j <= q; j++) { g.fillRect(x + j * gr.ps, y, gr.ps, gr.ps); g.fillRect(x, y + j * gr.ps, gr.ps, gr.ps); } g.fillRect(x - gr.ps, y - gr.ps, 3 * gr.ps, 3 * gr.ps); }}); } }
    if (over) { const t = Math.min(1, ov * 5), c = COL[aw ? gA : gD], hgt = Math.round(24 * t); R.push({y: cy + 2 * ps, d: () => { const x = gr.r(cx), y = gr.r(cy + 4 * ps), p = gr.ps, F = (i, j, w, h, q) => { g.fillStyle = q; g.fillRect(x + i * p, y - j * p, w * p, h * p); };   // the winner's colours go up
      F(-1, hgt + 1, 4, hgt + 2, '#07070c'); F(0, hgt, 2, hgt, '#d8cfb4'); if (t >= 1) for (let i = 0; i < 16; i++) { const wv = Math.round(Math.sin(tn / 130 - i * .55) * Math.min(1.4, i * .2)); F(2 + i, hgt + 1 - wv, 1, 11, '#07070c'); F(2 + i, hgt - wv, 1, 9, css(i < 15 ? c[1] : [7, 7, 12])); F(2 + i, hgt - wv, 1, 3, css(i < 15 ? c[0] : [7, 7, 12])); } }}); }
    R.sort((a, b) => a.y - b.y).forEach(r => { g.globalAlpha = fa; r.d(); }); g.restore(); }

  /* ---- turf, borders and the out-of-play area (day and night), drawn under the map's labels and cached with them ---- */
  const lines = true;
  const own = i => { const m = UI.warMask; return m?.nb === i && performance.now() < m.t ? m.owner : G.nb[i]?.owner; }, side = i => { const o = i == null || i < 0 ? null : own(i); return o === 'me' ? 1 : o === 'oc' ? 2 : 0; };
  const gangOf = v => COL[v === 1 ? G.gang : G.rival] || COL.cartel;
  function outPic() {   // everything outside the district sinks to the night screens' blue-black, with the last few pixels before the edge left lighter
    if (P.out) return P.out; const {w, h, I8, D8} = P, c = mk(w, h), x = c.getContext('2d'), I = x.createImageData(w, h), v = I.data;
    for (let i = 0; i < w * h; i++) { const o = i * 4; if (I8[o]) continue; const l = D8[o] + D8[o + 1] + D8[o + 2]; v[o] = 6; v[o + 1] = 8; v[o + 2] = 19; v[o + 3] = l > 185 && D8[o] >= D8[o + 2] ? 120 : 212; }
    x.putImageData(I, 0, 0); return P.out = c; }
  function turfPic(T) {   // gang colour on the ground only: roofs, windows, trees and roads keep their own colours. Borders are pixels too: bold round each gang's turf, stitched and faint between neighbourhoods
    const sig = [T, lines, UI.nightOn ? 1 : 0, G.gang, G.rival, IDS.map(side).join('')].join(); if (P.turf?.sig === sig) return P.turf.c; const {w, h, I8} = P, c = P.turf?.c || mk(w, h), x = c.getContext('2d'), I = x.createImageData(w, h), v = I.data, S1 = new Uint8Array(256); for (const i of IDS) S1[i + 1] = side(i);
    const put = (o, q, a) => { v[o] = q[0]; v[o + 1] = q[1]; v[o + 2] = q[2]; v[o + 3] = a; }, C1 = [null, gangOf(1), gangOf(2)], n = UI.nightOn;
    for (let y = 0; y < h; y++) for (let z = 0; z < w; z++) { const i = y * w + z, o = i * 4, id = I8[o], me = S1[id]; if (!id) { if (!lines) continue; let t = 0; for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < w * h && S1[I8[j * 4]]) t = 1; if (t) put(o, [7, 7, 12], 190); continue; }
      if (me && I8[o + 1] & 5) put(o, C1[me][1], n ? 92 : 128); else if (me && P.D8[o + 1] > P.D8[o] && P.D8[o + 1] > P.D8[o + 2]) put(o, C1[me][1], n ? 40 : 66); if (!lines) continue;
      if (me) { let d = 9; for (let k = 1; k <= T + 1 && d === 9; k++) { const a = z >= k ? S1[I8[(i - k) * 4]] : 0, b = z + k < w ? S1[I8[(i + k) * 4]] : 0, e = y >= k ? S1[I8[(i - k * w) * 4]] : 0, f = y + k < h ? S1[I8[(i + k * w) * 4]] : 0; if (a !== me || b !== me || e !== me || f !== me) d = k; }
        if (d <= T) { put(o, d === 1 && T > 1 || T === 1 ? C1[me][0] : C1[me][1], n ? 190 : 255); continue; } if (d === T + 1) { put(o, C1[me][2], n ? 130 : 200); continue; } }
      const rt = z + 1 < w ? I8[o + 4] : id, dn = y + 1 < h ? I8[o + w * 4] : id; if ((rt && rt !== id && S1[rt] === me) || (dn && dn !== id && S1[dn] === me)) { if ((z + y >> 1) % 3 && P.D8[o] + P.D8[o + 1] + P.D8[o + 2] < 330) put(o, me ? C1[me][0] : [236, 226, 204], n ? 40 : me ? 130 : 130); } }
    x.putImageData(I, 0, 0); P.turf = {sig, c}; return c; }
  const can2 = () => live() && P.ok;
  function plot(g, pts, tf, u, w, col, gx, gy, skip) {   // a line made of square pixels on the art's own grid; pts in km
    g.fillStyle = col; const W = g.canvas.width + 40, H = g.canvas.height + 40, o = (w - 1) / 2 | 0; let n = 0, px, py;
    pts.forEach((q, k) => { const x = Math.floor((tf.a * q[0] + tf.e - gx) / u), y = Math.floor((tf.d * q[1] + tf.f - gy) / u); if (k) { const dx = Math.abs(x - px), dy = Math.abs(y - py), sx = x > px ? 1 : -1, sy = y > py ? 1 : -1, bx0 = Math.min(x, px) * u + gx, bx1 = Math.max(x, px) * u + gx, by0 = Math.min(y, py) * u + gy, by1 = Math.max(y, py) * u + gy;
        if (bx1 < -40 || bx0 > W || by1 < -40 || by0 > H) { n += Math.max(dx, dy); px = x; py = y; return; } let e = dx - dy; while (px !== x || py !== y) { if (!skip || !skip(n)) g.fillRect(Math.round((px - o) * u + gx), Math.round((py - o) * u + gy), Math.ceil(w * u), Math.ceil(w * u)); n++; const e2 = 2 * e; if (e2 > -dy) { e -= dy; px += sx; } if (e2 < dx) { e += dx; py += sy; } } }
      px = x; py = y; }); }
  function ground(g, m) {   // called from under(): true when it drew the turf, so the old wash and outlines are skipped
    if (!live()) return false; load(); if (!P.ok || !G) return false; const tf = g.getTransform(), k = tf.a, lv = window.CityMap?.pixelInfo?.()?.level, det = lv === 'L0' || lv === 'L1'; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = false; const W = g.canvas.width, H = g.canvas.height;
    if (!det) { const ps = k * P.mpp / 1000, x = Math.round(k * P.x0 + tf.e), y = Math.round(tf.d * P.y1 + tf.f), w = Math.round(P.w * ps), h = Math.round(P.h * ps); g.fillStyle = 'rgba(6,8,19,.83)'; if (x > 0) g.fillRect(0, 0, x, H); if (x + w < W) g.fillRect(x + w, 0, W, H); if (y > 0) g.fillRect(Math.max(0, x), 0, w + Math.min(0, x), y); if (y + h < H) g.fillRect(Math.max(0, x), y + h, w + Math.min(0, x), H);
      const cssps = ps / (k / m.s); g.drawImage(outPic(), x, y, w, h); g.drawImage(turfPic(Math.max(1, Math.round(2.2 / cssps))), x, y, w, h); }
    else { g.setTransform(tf); const b = m.NB, all = new Path2D(); for (const i of IDS) if (b[i]) all.addPath(b[i].path); all.rect(-80, -80, 160, 160); g.fillStyle = 'rgba(6,8,19,.5)'; g.fill(all, 'evenodd');
      for (const i of IDS) { const v = side(i); if (v && b[i]) { g.fillStyle = css(gangOf(v)[1], UI.nightOn ? .13 : .17); g.fill(b[i].path, 'evenodd'); } } g.setTransform(1, 0, 0, 1, 0, 0);
      if (lines) { const u = k * (lv === 'L0' ? .005 : .01), gx = Math.round(k * P.mx0 + tf.e), gy = Math.round(tf.d * P.my1 + tf.f), idAt = (x, y) => { const a = Math.floor((x - P.x0) * 1000 / P.mpp), e = Math.floor((P.y1 - y) * 1000 / P.mpp); return a < 0 || e < 0 || a >= P.w || e >= P.h ? -1 : P.I8[(e * P.w + a) * 4] - 1; }, D = 1.6 * P.mpp / 1000;
        const runs = [[], []]; for (const i of IDS) { const n = b[i]; if (!n) continue; const me = side(i); for (const pl of n.polys) for (const rg of pl.rings) { let cur = null, kind = 9; const N = rg.length / 2; for (let q = 0; q < N; q++) { const r2 = (q + 1) % N, x0 = rg[2 * q], y0 = rg[2 * q + 1], x1 = rg[2 * r2], y1 = rg[2 * r2 + 1], L = Math.hypot(x1 - x0, y1 - y0); if (!L) continue; const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, nx = -(y1 - y0) / L * D, ny = (x1 - x0) / L * D, A = idAt(mx + nx, my + ny), B = idAt(mx - nx, my - ny), oth = A === i ? B : A, os = side(oth), t = me && os !== me ? 1 : os && !me ? -1 : 0; if (t !== kind) { cur = {i, me, p: [[x0, y0]]}; kind = t; if (t >= 0) runs[t].push(cur); } cur.p.push([x1, y1]); } } }
        const a = UI.nightOn; for (const l of runs[0]) plot(g, l.p, tf, u, 1, l.me ? css(gangOf(l.me)[0], a ? .25 : .5) : `rgba(236,226,204,${a ? .12 : .34})`, gx, gy, n => n % 5 > 2);
        for (const l of runs[1]) { const C = gangOf(l.me); g.globalAlpha = a ? .7 : 1; plot(g, l.p, tf, u, 5, '#07070c', gx, gy); plot(g, l.p, tf, u, 3, css(C[1]), gx, gy); plot(g, l.p, tf, u, 1, css(C[0]), gx, gy); g.globalAlpha = 1; } } }
    g.restore(); return true; }
  function links(g, list, tn) {   // supply lines as pixels: a dark edge and a bright core, dots marching the way the product moves on the tapped operation
    if (!live() || !P.ok || !lines) return false; const {tf, u, gx, gy} = wgrid(g);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); for (const pass of [0, 1]) for (const l of list) { const c = l.col.split(',').map(Number); g.globalAlpha = l.a; if (!pass) plot(g, l.path, tf, u, 3, 'rgba(7,7,12,.8)', gx, gy); else { plot(g, l.path, tf, u, 1, css(l.hot ? c : c.map(q => q * .86 | 0)), gx, gy); if (l.hot) plot(g, l.path, tf, u, 1, '#fff6d8', gx, gy, n => (((n - Math.floor(tn / 70)) % 7) + 7) % 7 > 1); } } g.restore(); return true; }

  /* the art's grid under a world transform, for lines drawn every frame */
  function wgrid(g) { const tf = g.getTransform(), k = tf.a, lv = window.CityMap?.pixelInfo?.()?.level, det = lv === 'L0' || lv === 'L1', dpr = k / window.__map.V.s, ps = k * (lv === 'L0' ? 5 : det ? 10 : P.mpp) / 1000; return {tf, k, det, dpr, ps, u: ps * Math.max(1, Math.ceil(1.5 * dpr / ps)), gx: Math.round(k * (det ? P.mx0 : P.x0) + tf.e), gy: Math.round(tf.d * (det ? P.my1 : P.y1) + tf.f)}; }
  const EDGE = new Map();
  function edgePic(i, col, dash, T) {   // one neighbourhood's outline, cropped to its box and kept: dark line outside, colour inside
    const key = [i, col, dash, T].join('|'); if (EDGE.has(key)) return EDGE.get(key); if (EDGE.size > 80) EDGE.clear(); const {w, h, I8} = P, id = i + 1; let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (I8[(y * w + x) * 4] === id) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 < 0) { EDGE.set(key, null); return null; }
    x0--; y0--; const W = x1 - x0 + 2, H = y1 - y0 + 2, c = mk(W, H), q = c.getContext('2d'), I = q.createImageData(W, H), v = I.data, rgb = col.split(',').map(Number), inn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && I8[(y * w + x) * 4] === id;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = x + x0, Y = y + y0, me = inn(X, Y), o = (y * W + x) * 4; let d = 9; for (let k = 1; k <= T && d === 9; k++) if (inn(X - k, Y) !== me || inn(X + k, Y) !== me || inn(X, Y - k) !== me || inn(X, Y + k) !== me) d = k; if (d === 9 || (!me && d > 1)) continue;
      if (me) { if (dash && ((X + Y) / (3 * T) | 0) % 2) { v[o] = v[o + 1] = 7; v[o + 2] = 12; v[o + 3] = 220; continue; } v[o] = rgb[0]; v[o + 1] = rgb[1]; v[o + 2] = rgb[2]; v[o + 3] = 255; } else { v[o] = v[o + 1] = 7; v[o + 2] = 12; v[o + 3] = 170; } }
    q.putImageData(I, 0, 0); const e = {c, x0, y0}; EDGE.set(key, e); return e; }
  function edge(g, i, col, a = 1, dash = 0) {   // outline a neighbourhood: rival moves, card targets, what a war puts at stake
    if (!live() || !P.ok) return false; const G2 = wgrid(g); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = a; g.imageSmoothingEnabled = false;
    if (!G2.det) { const e = edgePic(i, col, dash, Math.max(1, Math.round(2.4 * G2.dpr / G2.ps))); if (e) g.drawImage(e.c, Math.round(G2.gx + e.x0 * G2.ps), Math.round(G2.gy + e.y0 * G2.ps), Math.round(e.c.width * G2.ps), Math.round(e.c.height * G2.ps)); }
    else { const n = window.__map.NB()[i], c = css(col.split(',').map(Number)); for (const [w, q] of [[4, 'rgba(7,7,12,.7)'], [2, c]]) for (const pl of n?.polys || []) for (const rg of pl.rings) { const p = []; for (let k = 0; k < rg.length; k += 2) p.push([rg[k], rg[k + 1]]); p.push(p[0]); plot(g, p, G2.tf, G2.u, w, q, G2.gx, G2.gy, dash ? z => z % 10 > 5 : null); } }
    g.restore(); return true; }
  function trail(g, pts, col, a = 1, thin = 0, head = null) {   // a route: dashes marching along the streets, with an arrow's tip if head is given
    if (!live() || !P.ok) return false; const q = wgrid(g), T = performance.now(), c = css(col.split(',').map(Number)); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = a; const mv = n => (((n - Math.floor(T / 55)) % 9) + 9) % 9;
    plot(g, pts, q.tf, q.u, thin ? 3 : 5, 'rgba(7,7,12,.8)', q.gx, q.gy, thin ? n => mv(n) > 5 : null); plot(g, pts, q.tf, q.u, thin ? 1 : 3, c, q.gx, q.gy, thin ? n => mv(n) > 5 : null); if (!thin) plot(g, pts, q.tf, q.u, 1, '#ffeee6', q.gx, q.gy, n => mv(n) > 3);
    if (head) { const x = Math.floor((q.tf.a * head.x + q.tf.e - q.gx) / q.u), y = Math.floor((q.tf.d * head.y + q.tf.f - q.gy) / q.u), F = (z, w, f) => { g.fillStyle = f; for (let j = -z; j <= z; j++) { const e = w - Math.abs(j); if (e >= 0) g.fillRect(Math.round((x - e) * q.u + q.gx), Math.round((y + j) * q.u + q.gy), Math.ceil((2 * e + 1) * q.u), Math.ceil(q.u)); } }; F(5, 5, '#07070c'); F(4, 4, c); F(1, 1, '#ffeee6'); }
    g.restore(); return true; }
  function ring(g, x, y, r, col, a, w = 2) { if (!live() || !P.ok) return false; const q = wgrid(g), p = []; for (let k = 0; k <= 48; k++) p.push([x + Math.cos(k * Math.PI / 24) * r, y + Math.sin(k * Math.PI / 24) * r]); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = a; plot(g, p, q.tf, q.u, w, css(col.split(',').map(Number)), q.gx, q.gy); g.restore(); return true; }

  /* a parcel on the move, as pixels: a bright dot with a short tail */
  function parcel(g, m, f, tn) { const k = Math.min(1, (tn - f.t0) / f.dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2, gr = grid(m, g), p = gr.det ? gr.ps * 2 : gr.ps, col = (f.col || '110,235,140'), H = along(f.runner, e), x = m.X(H.x), y = m.Y(H.y); g.save();
    stamp(g, halo(col, 9), x, y, p, gr, .8, 'lighter'); for (let j = 9; j >= 1; j--) { const q = along(f.runner, Math.max(0, e - j * .016)); g.fillStyle = `rgba(${col},${(.85 * (1 - j / 10)).toFixed(2)})`; g.fillRect(gr.r(m.X(q.x) - p / 2), gr.r(m.Y(q.y) - p / 2), p, p); }
    const a = gr.r(x - p * 1.5), b = gr.r(y - p * 1.5); g.fillStyle = '#07070c'; g.fillRect(a - p, b, 5 * p, 3 * p); g.fillRect(a, b - p, 3 * p, 5 * p); g.fillStyle = `rgb(${col})`; g.fillRect(a, b, 3 * p, 3 * p); g.fillStyle = '#fff8e0'; g.fillRect(a, b, 2 * p, p); g.fillRect(a, b, p, 2 * p); g.restore(); }

  try { const ev = RAIN.event; RAIN.event = (k, ms = 0) => { if (window.WinterArt?.on && window.WinterArt.kind !== 'overcast' && k !== 'bolt') { if (window.WinterArt.gust(k, ms)) RAIN.gust(ms, k); return; } flash(k, ms); return ev(k, ms); }; } catch (_) {}
  return {ground, links, edge, trail, ring, night, clash, plan, parcel, can, load, live, streetS: STREET_S, get on() { return on; }, toggle() { on = !on; try { localStorage.setItem('dt_nightart', on ? '1' : '0'); } catch (_) {} window.CityMap?.invalidate?.(); return on; }, get debug() { return {ok: P.ok, win: P.win?.length, wat: P.wat?.length, roads: S.cars?.r.length}; }};
})();
window.NightArt = NA;
/* ---------- soft light (art chat): any set of neighbourhoods sits in a warm pool of light and the rest sinks into shade, with no outline.
   The same feel as the districts on the title screen. SOFT.draw(g, NB, all, lit) goes in under(), in world units; pictures are kept, so a still map costs one image. ---------- */
const SOFT = (() => {
  const RES = 30, PAD = .9, SHADE = .56, WARM = .2, CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches;   // metres per dot; km of slack; how dark; how warm
  let pic = null, box = null, key = '', t0 = 0, tick = 0;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function blur(a, w, h, r) {   // two passes of a running average each way: a smooth fall-off without canvas filters, which some phones lack
    const b = new Float32Array(a.length), n = 2 * r + 1;
    for (let k = 0; k < 2; k++) {
      for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { b[y * w + x] = s / n; s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / n; s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } } }
    return a; }
  function build(NB, all, lit) {
    const b = [1e9, 1e9, -1e9, -1e9]; for (const i of all) { const q = NB[i]?.bb || nbBox(i); if (!q) continue; b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); }
    box = [b[0] - PAD, b[1] - PAD, b[2] + PAD, b[3] + PAD]; const k = 1000 / RES, w = Math.ceil((box[2] - box[0]) * k), h = Math.ceil((box[3] - box[1]) * k);
    const c = mk(w, h), x = c.getContext('2d', {willReadFrequently: true}); x.setTransform(k, 0, 0, -k, -box[0] * k, box[3] * k); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineWidth = .04; for (const i of lit) if (NB[i]) { x.fill(NB[i].path, 'evenodd'); x.stroke(NB[i].path); }
    const I = x.getImageData(0, 0, w, h), v = I.data, a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = v[i * 4 + 3] / 255;
    const near = blur(a.slice(), w, h, Math.round(110 / RES)), far = blur(a, w, h, Math.round(330 / RES));
    const s = x.createImageData(w, h), z = s.data, gl = mk(w, h), y = gl.getContext('2d'), J = y.createImageData(w, h), q = J.data;
    for (let i = 0; i < a.length; i++) { const l = Math.min(1, near[i] * .75 + far[i] * .6), o = i * 4; z[o] = 5; z[o + 1] = 7; z[o + 2] = 18; z[o + 3] = 255 * SHADE * (1 - l); q[o] = 255; q[o + 1] = 176; q[o + 2] = 92; q[o + 3] = 255 * WARM * l * l; }
    x.putImageData(s, 0, 0); y.putImageData(J, 0, 0); return {c, gl}; }
  function draw(g, NB, all, lit) {
    if (!lit?.length) { key = ''; return; } const k = DIST + '|' + [...lit].sort().join(); if (k !== key) { pic = build(NB, all, lit); key = k; t0 = performance.now(); }
    const f = CALM ? 1 : Math.min(1, (performance.now() - t0) / 320), a = .35 + .65 * f, [x0, y0, x1, y1] = box, B = 60; g.save(); g.globalAlpha = a; g.fillStyle = `rgba(5,7,18,${SHADE})`;
    g.fillRect(x0 - B, y0 - B, B, y1 - y0 + 2 * B); g.fillRect(x1, y0 - B, B, y1 - y0 + 2 * B); g.fillRect(x0, y0 - B, x1 - x0, B); g.fillRect(x0, y1, x1 - x0, B);
    g.imageSmoothingEnabled = true; g.translate(x0, y1); g.scale(1, -1); g.drawImage(pic.c, 0, 0, x1 - x0, y1 - y0); g.globalCompositeOperation = 'lighter'; g.drawImage(pic.gl, 0, 0, x1 - x0, y1 - y0); g.restore();
    if (f < 1) { clearTimeout(tick); tick = setTimeout(() => window.CityMap?.invalidate?.(), 55); } }   // the light comes up over a third of a second
  return {draw}; })();
/* ---- draw: drawing on the map: under (cached), world, screen, glyphs, pills ---- */
function under(g, m) {  // neighbourhood fills, drawn under the map's labels and cached by the map; the game invalidates when they change
  if (!D || !G) return;
  const {NB, px} = m, tg = curTg(), art = NA.ground(g, m);
  for (const i of IDS) {
    const n = NB[i]; if (!n) continue; const st = G.nb[i];
    const own = UI.warMask?.nb === i && performance.now() < UI.warMask.t ? UI.warMask.owner : st?.owner;
    let fill = null;
    if (own === 'me') fill = `rgba(${meCol()},.30)`;
    else if (own === 'oc') fill = `rgba(${themCol()},.30)`;   // turf in each gang's colour: green read as parks
    if (fill && !art) { g.fillStyle = fill; g.fill(n.path, 'evenodd'); }
    if (!art) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.2 * px; g.stroke(n.path); }
    if (G.phase === 'play' && F()?.stakeout?.[i]) { g.fillStyle = 'rgba(80,120,255,.16)'; g.fill(n.path, 'evenodd'); }
    if (UI.focus != null && i !== UI.focus && G.phase === 'play') { g.fillStyle = 'rgba(4,5,7,.62)'; g.fill(n.path, 'evenodd'); }
    if (UI.dragNb === i) { g.fillStyle = tg && tg.nbs.includes(i) ? 'rgba(255,255,255,.18)' : 'rgba(255,90,80,.2)'; g.fill(n.path, 'evenodd'); }
  }
}
const ART_BOX = {};   // the pixel art's extent per district (km), from its manifest
function edgeFade(g) {   // the detailed art fades to the night colour at its edges, instead of ending in a hard line; past it, the same colour
  if (mapSrc() !== 'pixel' || !hasPixel()) return; const b = ART_BOX[DIST];
  if (b === undefined) { ART_BOX[DIST] = null; fetch(CITY.manifest(DIST, 'summer')).then(r => r.json()).then(j => { if (j.x0 != null) { ART_BOX[DIST] = [j.x0, j.y0, j.x1, j.y1]; window.CityMap?.redraw?.(); } }).catch(() => {}); return; }
  if (!b) return; const [x0, y0, x1, y1] = b, F = Math.min(.45, (x1 - x0) * .07), C = '7,8,14', BIG = 60;
  g.save(); g.fillStyle = `rgb(${C})`;
  g.fillRect(x0 - BIG, y0 - BIG, BIG, y1 - y0 + 2 * BIG); g.fillRect(x1, y0 - BIG, BIG, y1 - y0 + 2 * BIG); g.fillRect(x0, y0 - BIG, x1 - x0, BIG); g.fillRect(x0, y1, x1 - x0, BIG);
  const side = (ax, ay, bx, by, rx, ry, rw, rh) => { const gr = g.createLinearGradient(ax, ay, bx, by); gr.addColorStop(0, `rgba(${C},1)`); gr.addColorStop(1, `rgba(${C},0)`); g.fillStyle = gr; g.fillRect(rx, ry, rw, rh); };
  side(x0, 0, x0 + F, 0, x0, y0, F, y1 - y0); side(x1, 0, x1 - F, 0, x1 - F, y0, F, y1 - y0); side(0, y0, 0, y0 + F, x0, y0, x1 - x0, F); side(0, y1, 0, y1 - F, x0, y1 - F, x1 - x0, F);
  g.restore();
}
function underSig() {  // everything under() depends on; when it changes the map's cached frame is rebuilt
  if (!G) return 'none';
  const wm = UI.warMask && performance.now() < UI.warMask.t ? UI.warMask.nb + UI.warMask.owner : '';
  return [G.phase, UI.focus, UI.dragNb, wm, UI.setupGrp?.join(), UI.dragNb != null && UI.sel !== null ? G.hand[UI.sel] : '', Object.keys(F()?.stakeout || {}).join(),
    IDS.map(i => G.nb[i].owner).join()].join('|');
}
function world(g, m) {  // world transform active (km units, y up): drawn above the map's labels every frame
  if (!D) return;
  const {NB, px} = m;
  if (G) { const sg = underSig(); if (sg !== UI.usig) { UI.usig = sg; window.CityMap?.invalidate?.(); } }
  { const nk = nightK(), bd = +(BD_DAY + (BD_NIGHT - BD_DAY) * nk).toFixed(3); if (bd !== bdLast) { bdLast = bd; window.CityMap?.setBackdropDim?.(bd, '#05070f'); }
    if (nk > 0 && !NA.live()) { const vb = viewBox(); if (vb) { g.fillStyle = `rgba(4,9,30,${(.58 * nk).toFixed(3)})`; g.fillRect(vb[0] - 3, vb[1] - 3, vb[2] - vb[0] + 6, vb[3] - vb[1] + 6); } }
    if ((nk > 0 && nk < 1) || (UI.nightOn && performance.now() - UI.nightT0 < 1300) || (!UI.nightOn && performance.now() - (UI.nightT0 || 0) < 1300)) requestAnimationFrame(() => (window.CityMap?.redrawOverlay || window.CityMap?.redraw)?.call(window.CityMap)); }
  if (G) edgeFade(g);   // every frame, not in the map's kept picture: that one slides while you pan, and the dark edge flickered behind it
  if (G?.phase === 'setup') {   // choosing where to start: faint borders to pick from, then only the soft light
    if (UI.setupGrp?.length) SOFT.draw(g, NB, IDS, UI.setupGrp); else { SOFT.draw(g, NB, IDS, null); g.lineJoin = 'round'; for (const [w, c] of [[3, 'rgba(6,8,14,.45)'], [1.2, 'rgba(255,240,205,.5)']]) { g.lineWidth = w * px; g.strokeStyle = c; for (const i of IDS) if (NB[i]) g.stroke(NB[i].path); } } }
  const tg = curTg();
  for (const i of IDS) {
    const n = NB[i]; if (!n) continue;
    const st = G?.nb[i];
    if (G?.phase === 'play' && F()?.stakeout?.[i]) { try { watchDots(g, i, n, px); } catch (e) { console.error(e); } ambient(); }
    if (G?.phase === 'play' && UI.pending?.sites && UI.pending.nb !== i && CARDS[G.hand[UI.pending.k]]?.cls === 'op' && Rules.hops(UI.pending.nb, i) <= Rules.GANGS[G.gang].reach) { if (!NA.edge(g, i, '150,205,255', .5)) { g.setLineDash([4 * px, 4 * px]); g.strokeStyle = 'rgba(150,205,255,.55)'; g.lineWidth = 1.4 * px; g.stroke(n.path); g.setLineDash([]); } }   /* placing an operation: the neighbourhoods its links can reach */
    if ((tg && tg.nbs.includes(i)) || UI.pending?.nb === i) {
      if (!NA.edge(g, i, '255,248,226', UI.pending?.nb === i ? 1 : .72)) { g.strokeStyle = `rgba(255,255,255,${UI.pending?.nb === i ? .9 : .5})`; g.lineWidth = 1.8 * px; g.stroke(n.path); }
    }
  }
  const warPlan0 = G && G.phase === 'play' && !G.scoring && bossWeek() && !G.bossDone;   // war week, planning: what each side stands to lose, dashed
  if (warPlan0 && NA.live()) { const s = warStakes(); for (const j of s.theirs) NA.edge(g, j, '126,224,138', .95, 1); for (const i of s.mine) NA.edge(g, i, '255,110,100', .95, 1); }
  else if (warPlan0) { const s = warStakes(); g.setLineDash([6 * px, 5 * px]); g.lineWidth = 2.4 * px;
    g.strokeStyle = 'rgba(126,224,138,.9)'; for (const j of s.theirs) if (NB[j]) g.stroke(NB[j].path);
    g.strokeStyle = 'rgba(255,110,100,.9)'; for (const i of s.mine) if (NB[i]) g.stroke(NB[i].path); g.setLineDash([]); }
  if (G && G.phase === 'play') { const tw = performance.now(); let any = false;
    G.intents.forEach((it, k) => { if (!it || it.kind === 'Quiet' || it.done || it.cancelled || it.nb == null || !NB[it.nb]) return; if (!(UI.introDone >= k || UI.introK === k || G.night)) return;
      const col = it.who === 'OC' ? '255,80,70' : '90,150,255', a = UI.inspect?.intent === k ? 1 : QUALITY.low ? .75 : .5 + .4 * Math.sin(tw / 330 + k * 1.7); any = !QUALITY.low; if (NA.edge(g, it.nb, col, .35 + .65 * a)) return;
      g.strokeStyle = `rgba(${col},${(a * .35).toFixed(3)})`; g.lineWidth = 9 * px; g.stroke(NB[it.nb].path); g.strokeStyle = `rgba(${col},${a.toFixed(3)})`; g.lineWidth = 2.6 * px; g.stroke(NB[it.nb].path); });
    if (any) ambient(); }
  if (G) { try { patrol(g, NB, px); } catch (e) { console.error(e); } try { worldFx(g, NB, px); } catch (e) { console.error(e); } }
  else cityMask(g, NB, px);
}
function warLine(g, path, e, col, w, a, px, dash) {
  const h = along(path, e), pts = path.slice(0, h.i + 1).concat([[h.x, h.y]]); g.lineCap = g.lineJoin = 'round';
  const tr = () => { g.beginPath(); pts.forEach((q, n) => n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); };
  if (dash && NA.trail(g, pts, col, a, 1)) return h;
  if (dash) { g.setLineDash([5 * px, 5 * px]); g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = 2 * px; tr(); g.setLineDash([]); return h; }
  g.strokeStyle = `rgba(8,8,10,${(.8 * a).toFixed(3)})`; g.lineWidth = (5 + 1.6 * Math.min(4, w)) * px; tr();
  g.strokeStyle = `rgba(${col},${a.toFixed(3)})`; g.lineWidth = (2.4 + 1.2 * Math.min(4, w)) * px; tr(); return h;
}
const RIM = {};  // each neighbourhood's outer ring pulled 10% toward its centre, with its length, for the watch dots
function rimOf(i, n) { if (RIM[i]) return RIM[i];
  const ring = n.polys.reduce((a, p) => (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]) > (a.bb[2] - a.bb[0]) * (a.bb[3] - a.bb[1]) ? p : a).rings[0], c = NBD[i].c, cx = c[0] / 1000, cy = c[1] / 1000;
  const pts = []; for (let k = 0; k + 1 < ring.length; k += 2) pts.push([cx + (ring[k] - cx) * .9, cy + (ring[k + 1] - cy) * .9]); let L = 0; const acc = [0]; for (let k = 1; k < pts.length; k++) { L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); acc.push(L); }
  return RIM[i] = {pts, acc, L}; }
function watchDots(g, i, n, px) {  // a stakeout: three patrol lights slowly circling inside the neighbourhood
  const r = rimOf(i, n), t = performance.now() / 1000; if (!r.L) return;
  for (let d = 0; d < 3; d++) { let s = ((t * .06 * r.L + d * r.L / 3) % r.L), k = 1; while (k < r.acc.length - 1 && r.acc[k] < s) k++;
    const a = r.pts[k - 1], b = r.pts[k], f = (s - r.acc[k - 1]) / Math.max(1e-9, r.acc[k] - r.acc[k - 1]), x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, red = Math.floor(t * 3 + d) % 2;
    g.fillStyle = red ? 'rgba(255,80,80,.35)' : 'rgba(80,130,255,.35)'; g.beginPath(); g.arc(x, y, 9 * px, 0, 6.3); g.fill();
    g.fillStyle = red ? '#ff6b6b' : '#6b9bff'; g.beginPath(); g.arc(x, y, 3.2 * px, 0, 6.3); g.fill(); } }
const LINK_COL = {cut: '190,120,255', sell: '255,194,74'}, POP_MS = 2800;
const linkPop = tn => { const p = UI.linkPop, k = p ? (tn - p.t0) / POP_MS : -1; return k >= 0 && k < 1 ? k : null; };   // an operation just placed: its new links show their × and fade
const touches = (l, sid) => sid != null && (+l[0] === +sid || +l[1] === +sid);
function linkShown() { return !!G && G.phase === 'play'; }
function strokePath(g, path) { g.beginPath(); path.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); }
function drawLinks(g, px, tn) {   // links follow the roads: faint while you plan, bright for the operation you tapped or just placed, dashed for a site you're choosing
  if (!linkShown()) return; const b = curCalc(), sel = UI.inspect?.op, pop = linkPop(tn), hot = l => touches(l, sel) || (pop != null && touches(l, UI.linkPop.site));
  const PX = NA.links(g, b.links.map(l => ({path: Rules.sitePath(l[0], l[1]), col: LINK_COL[l[2]] || LINK_COL.sell, a: hot(l) ? 1 : G.night ? .4 : .95, hot: hot(l)})).concat(G.night ? [] : (b.dry || []).map(l => ({path: Rules.sitePath(l[0], l[1]), col: '206,212,222', a: .8, hot: false}))), tn);   /* dry links (a Stash with nothing to pass on) in faint grey */
  g.save(); g.lineCap = g.lineJoin = 'round';
  if (!PX) for (const l of b.links) { const path = Rules.sitePath(l[0], l[1]), mine = hot(l), col = LINK_COL[l[2]] || LINK_COL.sell, a = mine ? .95 : G.night ? .3 : .75;   // planning: every link stays clearly visible
    g.strokeStyle = 'rgba(5,7,10,.55)'; g.lineWidth = (mine ? 5 : 3.6) * px; strokePath(g, path); g.stroke();
    if (touches(l, sel)) { g.setLineDash([7 * px, 5 * px]); g.lineDashOffset = ((tn / 30) % 24) * -px; }
    g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = (mine ? 2.8 : 2.2) * px; g.stroke(); g.setLineDash([]); }
  if (!PX && !G.night) for (const l of b.dry || []) { const path = Rules.sitePath(l[0], l[1]); g.setLineDash([4 * px, 6 * px]); g.strokeStyle = 'rgba(5,7,10,.45)'; g.lineWidth = 3.4 * px; strokePath(g, path); g.stroke(); g.strokeStyle = 'rgba(200,205,214,.6)'; g.lineWidth = 1.8 * px; g.stroke(); g.setLineDash([]); }   /* a dry link: the Stash has nothing to pass on yet (no Lab). Shown so you see the line; it changes no money */
  const pv = UI.pending && !UI.pending.ops ? UI.pvLinks?.[UI.pick ?? UI.pending.sites[0]] : null;   // choosing a site: the links it would make
  for (const l of pv || []) { const path = Rules.sitePath(l[0], l[1]), col = LINK_COL[l[2]] || LINK_COL.sell;
    g.setLineDash([5 * px, 5 * px]); g.strokeStyle = 'rgba(5,7,10,.5)'; g.lineWidth = 4 * px; strokePath(g, path); g.stroke(); g.strokeStyle = `rgba(${col},.9)`; g.lineWidth = 2.2 * px; g.stroke(); g.setLineDash([]); }
  g.restore();
  if (sel != null || pop != null) ambient();
}
function linkLabels(g, X, Y, tn) {   // every link while you plan shows what it sells now: a sale its cash, a Lab → Stash link its share of what that Stash sells; bigger on the tapped operation
  if (!linkShown()) return; const b = curCalc(), sel = UI.inspect?.op, pop = linkPop(tn), placed = [];
  g.font = `400 11px ${BDF}`;
  const pv = UI.pending && !UI.pending.ops ? UI.pvLinks?.[UI.pick ?? UI.pending.sites[0]] : null, once = new Set(), list = [];
  for (const L of [...(pv || []), ...b.links]) { const [from, to] = L, key = from + '>' + to; if (once.has(key)) continue; once.add(key); const mine = touches([from, to], sel) || !!pv?.some(q => q[0] === from && q[1] === to); if (G.night && !mine) continue; list.push({L, mine}); }
  list.sort((p, q) => (q.mine - p.mine) || ((q.L[6] || 0) - (p.L[6] || 0)));   // the tapped operation's links first, then the biggest: those win a crowded spot
  const icons = Object.values(G.ops).map(o => ({x: X(SITES[o.site].x / 1000), y: Y(SITES[o.site].y / 1000)}));   // never cover an operation
  const T = [.5, .38, .62, .28, .72, .2, .8];
  for (const {L: [from, to, kind, , , , cash], mine} of list) {
    const t = `$${Math.round(cash || 0).toLocaleString('en-US')}`, col = kind === 'cut' ? '#e8e2d0' : '#ffc24a', sc = mine ? 1 : .85, w = (g.measureText(t).width + 18) * sc, h = 20 * sc, path = Rules.sitePath(from, to);   /* exact, so you can add them up; neutral cream for cuts */
    const free = (x, y) => !placed.some(r => Math.abs(r.x - x) < (r.w + w) / 2 + 2 && Math.abs(r.y - y) < (r.h + h) / 2 + 1) && !icons.some(c => Math.abs(c.x - x) < w / 2 + 11 && Math.abs(c.y - y) < h / 2 + 11);
    let spot = null; for (const k of T) { const m = along(path, k), x = X(m.x), y = Y(m.y) - 2; if (free(x, y)) { spot = {x, y}; break; } }
    if (!spot && mine) { const m = along(path, .5); spot = {x: X(m.x), y: Y(m.y) - 2}; }   // the tapped operation's own links always show
    if (!spot) continue;   // no clear place on its own line: left out rather than piled on another (tap an operation to see all of its links)
    placed.push({x: spot.x, y: spot.y, w, h});
    g.save(); g.globalAlpha = mine ? 1 : .9; g.translate(spot.x, spot.y); g.scale(sc, sc); pillNow(g, 0, 0, t, col, '#120d05'); g.restore(); }
  if (UI.tips && !G.night) for (const [from, to] of b.dry || []) { const m = along(Rules.sitePath(from, to), .5); pillNow(g, X(m.x), Y(m.y) - 2, 'needs a Lab', '#8a919c', '#120d05'); }   /* the dry link's label: a tip only */
}
function worldFx(g, NB, px) {
  const tn = performance.now(), ME = meCol(), THEM = themCol();
  drawLinks(g, px, tn);
  for (const f of UI.fx) if (f.runner && tn >= f.t0 && !NA.live()) {  // a runner carrying the take along the streets
    const k = Math.min(1, (tn - f.t0) / f.dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const rc = f.col || '110,235,140'; for (let j = 6; j >= 1; j--) { const q = along(f.runner, Math.max(0, e - j * .025)); g.fillStyle = `rgba(${rc},${(.42 * (1 - j / 7)).toFixed(3)})`; g.beginPath(); g.arc(q.x, q.y, (3.4 - j * .35) * px, 0, 6.3); g.fill(); }
    const h = along(f.runner, e), gr = g.createRadialGradient(h.x, h.y, 0, h.x, h.y, 11 * px); gr.addColorStop(0, `rgba(${rc},.95)`); gr.addColorStop(1, `rgba(${rc},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(h.x, h.y, 11 * px, 0, 6.3); g.fill(); g.fillStyle = '#eaffef'; g.beginPath(); g.arc(h.x, h.y, 2.6 * px, 0, 6.3); g.fill();
  }
  for (const f of UI.fx) if (f.war && tn >= f.t0 && !UI.street) {  // turf war: lines run out from each side's sites and meet; the loser's fall back
    const P = f.war, k = Math.min(1, (tn - f.t0) / f.dur), cA = f.who === 'me' ? ME : THEM, cD = f.who === 'me' ? THEM : ME, attWins = f.who === 'me' ? f.win : !f.win;
    const a = k > .9 ? (1 - k) / .1 : 1, grow = Math.min(1, k / .42), back = k > .78 ? (k - .78) / .22 : 0, tug = k > .42 && k < .78 ? Math.sin(tn / 40) * .014 : 0;
    const shove = back * .07 * (attWins ? 1 : -1), mx = P.meet.x + P.u.x * (tug + shove), my = P.meet.y + P.u.y * (tug + shove);
    const side = (arr, col, lose) => arr.forEach(q => { const e = lose ? grow * (1 - back) : grow; if (e > .01) warLine(g, q.path, e, col, q.w, a, px);
      g.fillStyle = `rgba(${col},${a.toFixed(3)})`; g.beginPath(); g.arc(q.x, q.y, (4 + Math.min(4, q.w)) * px, 0, 6.3); g.fill(); g.strokeStyle = `rgba(255,255,255,${(.8 * a).toFixed(3)})`; g.lineWidth = 1.2 * px; g.stroke(); });
    side(P.att, cA, !attWins); side(P.def, cD, attWins);
    if (k > .38 && k < .9) { const r = (7 + 4 * Math.abs(Math.sin(tn / 70))) * px; g.fillStyle = `rgba(255,236,190,${a.toFixed(3)})`; g.beginPath(); g.arc(mx, my, r * .55, 0, 6.3); g.fill();
      g.strokeStyle = `rgba(255,220,150,${(.9 * a).toFixed(3)})`; g.lineWidth = 1.6 * px; for (let n = 0; n < 6; n++) { const an = n * 1.047 + tn / 300, l1 = r * .9, l2 = r * (1.5 + .5 * Math.sin(tn / 50 + n)); g.beginPath(); g.moveTo(mx + Math.cos(an) * l1, my + Math.sin(an) * l1); g.lineTo(mx + Math.cos(an) * l2, my + Math.sin(an) * l2); g.stroke(); } }
    if (back > 0) { g.strokeStyle = `rgba(${attWins ? cA : cD},${(1 - back).toFixed(3)})`; g.lineWidth = 4 * px; g.beginPath(); g.arc(mx, my, (10 + 70 * back) * px, 0, 6.3); g.stroke(); }
  }
  if (G && G.phase === 'play' && UI.sel !== null && FXN(G.hand[UI.sel]) === 'Push' && !G.scoring) {  // preview: faint lines for each push you could make
    const t = curTg() || targetsFor('Push'), want = t.nbs.filter(i => G.nb[i].owner === 'oc' && (UI.dragNb == null || UI.dragNb === i)); UI.pvPlan = UI.pvPlan || {};
    for (const i of want) { const P = UI.pvPlan[i] || (UI.pvPlan[i] = warPlan(i, 'me'));
      P.att.forEach(q => warLine(g, q.path, 1, ME, q.w, .55, px, 1)); P.def.forEach(q => warLine(g, q.path, 1, THEM, q.w, .55, px, 1));
      if (!NA.ring(g, P.meet.x, P.meet.y, 7 * px, '255,236,190', .95, 1)) { g.strokeStyle = 'rgba(255,236,190,.9)'; g.lineWidth = 2 * px; g.beginPath(); g.arc(P.meet.x, P.meet.y, 7 * px, 0, 6.3); g.stroke(); } }
  }
  for (const f of UI.fx) if (f.raid && tn >= f.t0) {  // cars converge, then the site lights up
    const k = Math.min(1, (tn - f.t0) / f.dur), st = SITES[f.site], tx = st.x / 1000, ty = st.y / 1000, e = Math.min(1, k * 1.7);
    if (k > .55) { const kk = (k - .55) / .45, r = (10 + 40 * kk) * px; g.strokeStyle = `rgba(255,255,255,${(1 - kk).toFixed(3)})`; g.lineWidth = 4 * px; g.beginPath(); g.arc(tx, ty, r, 0, 6.3); g.stroke();
      g.fillStyle = `rgba(255,40,40,${(.35 * (1 - kk)).toFixed(3)})`; g.beginPath(); g.arc(tx, ty, r, 0, 6.3); g.fill(); }
  }
  for (const f of UI.fx) {
    if (f.nb == null || tn < f.t0 || !NB[f.nb]) continue;
    const k = Math.min(1, (tn - f.t0) / (f.dur || 1300)), n = NBD[f.nb], cx = n.c[0] / 1000, cy = n.c[1] / 1000, R = Math.sqrt(n.area) * .9 + .15, path = NB[f.nb].path;
    if (f.big && f.ping) { g.save(); g.clip(path, 'evenodd'); for (let q = 0; q < 3; q++) { const kk = Math.min(1, Math.max(0, k * 1.3 - q * .22)); if (kk <= 0 || NA.ring(g, cx, cy, R * (.3 + 2.4 * kk), f.ping, (1 - kk) * .95, 3)) continue; g.strokeStyle = `rgba(${f.ping},${((1 - kk) * .95).toFixed(3)})`; g.lineWidth = (5 - q) * px; g.beginPath(); g.arc(cx, cy, R * (.3 + 2.4 * kk), 0, 6.3); g.stroke(); } g.restore(); continue; }
    g.save(); g.clip(path, 'evenodd');
    if (f.blob) {  // heat-map style glow that blooms and fades
      const r = R * (f.shrink ? 1.2 - .7 * k : .35 + .9 * Math.sqrt(k)), a = (f.k || .7) * Math.sin(Math.PI * Math.min(1, k * 1.15)) * .85;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(${f.blob},${a.toFixed(3)})`); gr.addColorStop(.55, `rgba(${f.blob},${(a * .45).toFixed(3)})`); gr.addColorStop(1, `rgba(${f.blob},0)`);
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
    if (f.spread) {  // new owner's colour spreads across the neighbourhood from the side it came from
      const s0 = f.from != null ? NBD[f.from] : n, sx = s0.c[0] / 1000, sy = s0.c[1] / 1000, r = (R * 2.6 + Math.hypot(sx - cx, sy - cy)) * Math.min(1, k * 1.4);
      const gr = g.createRadialGradient(sx, sy, Math.max(0, r - .25), sx, sy, r + .05); const a = .55 * (1 - Math.max(0, k - .6) / .4);
      gr.addColorStop(0, `rgba(${f.spread},${(a * .5).toFixed(3)})`); gr.addColorStop(.8, `rgba(${f.spread},${a.toFixed(3)})`); gr.addColorStop(1, `rgba(${f.spread},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(sx, sy, r + .05, 0, 6.3); g.fill();
    }
    if (f.sweep) {  // Task Force searchlight sweeping the neighbourhood
      const ang = k * Math.PI * 2.2 - Math.PI / 2, a = .5 * Math.sin(Math.PI * k);
      g.fillStyle = `rgba(${f.sweep},${a.toFixed(3)})`; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * 1.6, ang - .5, ang + .5); g.closePath(); g.fill();
    }
    g.restore();
    if (f.spread && !NA.edge(g, f.nb, f.spread, 1 - k)) { g.strokeStyle = `rgba(${f.spread},${(1 - k).toFixed(3)})`; g.lineWidth = 4 * px; g.stroke(path); }
    if (f.arrow && f.from != null) {  // the rival's route along the streets, drawn out from their turf, chevrons running along it
      const s0 = NBD[f.from], path = f.path || (f.path = route(s0.c[0] / 1000, s0.c[1] / 1000, cx, cy)), e = Math.min(1, k * 1.6), a = 1 - Math.max(0, k - .72) / .28;
      const head = along(path, e), pts = path.slice(0, head.i + 1).concat([[head.x, head.y]]);
      if (!NA.trail(g, pts, f.arrow, a, 0, head)) { g.save(); g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = `rgba(20,6,6,${(.85 * a).toFixed(3)})`; g.lineWidth = 9 * px; g.beginPath(); pts.forEach((p, n) => n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
      g.strokeStyle = `rgba(${f.arrow},${a.toFixed(3)})`; g.lineWidth = 5 * px; g.setLineDash([10 * px, 7 * px]); g.lineDashOffset = -performance.now() / 40 * px; g.stroke(); g.setLineDash([]);
      for (let q = 0; q < 4; q++) { const t = ((performance.now() / 1100 + q / 4) % 1) * e; if (t < .03) continue; const c2 = along(path, t);
        g.save(); g.translate(c2.x, c2.y); g.rotate(c2.ang); g.fillStyle = `rgba(255,235,230,${a.toFixed(3)})`; g.beginPath(); g.moveTo(5 * px, 0); g.lineTo(-3 * px, 4 * px); g.lineTo(-1 * px, 0); g.lineTo(-3 * px, -4 * px); g.closePath(); g.fill(); g.restore(); }
      g.beginPath(); g.arc(head.x, head.y, 6 * px, 0, 6.3); g.fillStyle = `rgba(${f.arrow},${a.toFixed(3)})`; g.fill(); g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; g.lineWidth = 1.5 * px; g.stroke();
      g.restore(); }
    }
    if (f.link) {  // a passive card feeding another: a beam that runs from giver to receiver
      const a = SITES[f.link[0]], b2 = SITES[f.link[1]]; if (a && b2) { const ax = a.x / 1000, ay = a.y / 1000, bx = b2.x / 1000, by = b2.y / 1000, e = Math.min(1, k * 2);
        g.strokeStyle = `rgba(${f.col},${(1 - k).toFixed(3)})`; g.lineWidth = 3 * px; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + (bx - ax) * e, ay + (by - ay) * e); g.stroke();
        g.fillStyle = `rgba(${f.col},${(1 - k).toFixed(3)})`; g.beginPath(); g.arc(ax + (bx - ax) * e, ay + (by - ay) * e, 4 * px, 0, 6.3); g.fill(); } }
    if (f.ping) {  // radar ping rings
      for (let q = 0; q < 2; q++) { const kk = Math.min(1, Math.max(0, k * 1.2 - q * .25)); if (kk <= 0 || NA.ring(g, cx, cy, R * (.2 + 1.3 * kk) * (f.big ? 2.2 : 1), f.ping, (1 - kk) * .9)) continue; g.strokeStyle = `rgba(${f.ping},${(1 - kk) * .9})`; g.lineWidth = 3 * px; g.beginPath(); g.arc(cx, cy, R * (.2 + 1.3 * kk) * (f.big ? 2.2 : 1), 0, 6.3); g.stroke(); }
    }
  }
}
const GLOW = {};  // cached light sprites for the night
function glowSprite(col) { if (GLOW[col]) return GLOW[col]; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${col},.95)`); gr.addColorStop(.25, `rgba(${col},.5)`); gr.addColorStop(1, `rgba(${col},0)`); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return GLOW[col] = c; }
function nightLights(g, X, Y, nk, W, H) {  // your spots and the rival's light up; the edges of the screen fall into dark
  g.save();
  const fl = .9 + .1 * Math.sin(performance.now() / 180), mine = glowSprite('255,196,110'), them = glowSprite('255,80,70');
  for (const o of Object.values(G.ops)) { const st = SITES[o.site]; if (!st) continue; const x = X(st.x / 1000), y = Y(st.y / 1000), r = 20 + 5 * (o.lvl || 1); g.globalAlpha = .7 * nk * fl; g.drawImage(mine, x - r, y - r, 2 * r, 2 * r); }
  for (const r0 of Object.values(G.rops || {})) { const st = SITES[r0.site]; if (!st) continue; const x = X(st.x / 1000), y = Y(st.y / 1000), r = 14 + 4 * (r0.lvl || 1); g.globalAlpha = .55 * nk; g.drawImage(them, x - r, y - r, 2 * r, 2 * r); }
  g.restore();
  if (nk > 0) ambient(); }
const NAMEW = {};   // text widths, kept
function hoodNames(g, m) {   // every neighbourhood's name: on the map where it fits, else in the margin with a line to it. All of them while choosing a start; in play only the ones that fit, when the map is too far out to write its own
  const setup = G.phase === 'setup'; UI.nameHits = []; if (!!window.GameNames !== setup) { window.GameNames = setup; window.CityMap?.invalidate?.(); }   // the map leaves the names to the game while choosing
  if (!setup && (m.s >= 90 || UI.nightOn || mapSrc() !== 'pixel')) return; const NB = window.__map?.NB(); if (!NB) return; const {X, Y, W, H, s} = m, sz = innerHeight < 520 ? 8 : 8 * Math.max(1, Math.round(1.4 * (UI.auto || 1) * 2) / 2), h = sz + 5, used = setup ? uiBlocks(['wBox', 'qBox', 'kBox', 'cBox', 'gMenu', 'gHint', 'gInfo']) : [];   // in play the names keep still while the map moves under the hand
  g.save(); g.font = `400 ${sz}px ${BDF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; const lit = setup && UI.setupGrp?.length ? new Set(UI.setupGrp) : null;
  if (!setup) for (const q of UI.hits) used.push([q.x - q.r, q.y - q.r, q.x + q.r, q.y + q.r]);
  const free = b => (!setup || (b[0] > 4 && b[2] < W - 4 && b[1] > 4 && b[3] < H - 4)) && !used.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
  const write = (t, x, y, on, i, w) => { x = Math.round(x); y = Math.round(y); const k = Math.max(1, sz / 8); g.fillStyle = '#0b090d'; for (const dx of [-k, 0, k]) for (const dy of [-k, 0, k]) if (dx || dy) g.fillText(t, x + dx, y + dy); g.fillStyle = on ? '#fff6dc' : '#8d8a94'; g.fillText(t, x, y); if (setup) UI.nameHits.push([x - w / 2 - 6, y - Math.max(h, 26) / 2, x + w / 2 + 6, y + Math.max(h, 26) / 2, i]); };
  const out = [];
  for (const i of IDS.slice().sort((a, b) => NB[a].a - NB[b].a)) { const n = NB[i], x = X(n.lx), y = Y(n.ly), t = n.n, w = NAMEW[sz + t] ??= g.measureText(t).width; if (x < -80 || y < -20 || x > W + 80 || y > H + 20) continue; let done = false;
    if (w < (n.bb[2] - n.bb[0]) * s * 1.35) for (const dy of [0, -h, h]) { const b = [x - w / 2 - 3, y + dy - h / 2, x + w / 2 + 3, y + dy + h / 2]; if (Math.abs(dy) < (n.bb[3] - n.bb[1]) * s * .5 && free(b)) { used.push(b); write(t, x, y + dy, !lit || lit.has(i), i, w); done = true; break; } }
    if (!done && setup && (!lit || lit.has(i))) out.push({i, x, y, t, w}); }
  if (out.length) { const d = nbBox(IDS), L = X(d[0]) - 12, R = X(d[2]) + 12, mid = (L + R) / 2;
    for (const side of [-1, 1]) { let last = -1e9; for (const o of out.filter(o => (o.x < mid ? -1 : 1) === side).sort((a, b) => a.y - b.y)) { let put = null;
      for (const sd of [side, -side]) { const cx = sd < 0 ? Math.max(o.w / 2 + 10, L - o.w / 2) : Math.min(W - o.w / 2 - 10, R + o.w / 2); for (let q = 0; q < 26 && !put; q++) for (const y of [o.y + q * h * .5, o.y - q * h * .5]) { const b = [cx - o.w / 2 - 3, y - h / 2, cx + o.w / 2 + 3, y + h / 2]; if (free(b)) { put = {b, cx, y, sd}; break; } } if (put) break; }
      if (!put) continue; used.push(put.b); const on = !lit || lit.has(o.i), ex = put.sd < 0 ? put.b[2] + 1 : put.b[0] - 1; for (const [lw, c] of [[3, 'rgba(8,8,12,.8)'], [1, on ? 'rgba(255,240,205,.8)' : 'rgba(150,148,160,.45)']]) { g.lineWidth = lw; g.strokeStyle = c; g.beginPath(); g.moveTo(ex, put.y); g.lineTo(ex + (put.sd < 0 ? 8 : -8), put.y); g.lineTo(o.x, o.y); g.stroke(); }
      g.fillStyle = on ? '#fff0cd' : '#8d8a94'; g.fillRect(o.x - 2, o.y - 2, 4, 4); write(o.t, put.cx, put.y, on, o.i, o.w); } } }
  g.restore(); }
function screen(g, m) {  // screen transform (px), after the map's own labels
  if (D && !G && UI.city) return;
  if (!D || !G) return;
  const {X, Y, s} = m; UI.hits = []; UI.pq = []; const P = markerPos(X, Y, s);
  { const nk = nightK(); if (nk > .01) { if (NA.live()) { NA.night(g, m, nk); ambient(); } else if (!QUALITY.low) nightLights(g, X, Y, nk, m.W, m.H); } }
  const tg = curTg();
  const pulse = .55 + .45 * Math.sin(performance.now() / 260);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // previews on target neighbourhoods
  if (tg && !UI.pending) for (const i of tg.nbs) { const n = NBD[i], t = UI.opts['n' + i]; if (!t) continue; const x = X(n.c[0] / 1000), y = Y(n.c[1] / 1000) - 22; pill(g, x, y, t, '#e8c14e', '#17150c', 2, {nb: i}); }
  // suggested sites for a pending placement
  if (UI.pending) UI.pending.sites.forEach((sid, r) => {
    const st = SITES[sid], x = X(st.x / 1000), y = Y(st.y / 1000);
    g.beginPath(); g.arc(x, y, 14, 0, 6.3); g.fillStyle = 'rgba(11,13,12,.75)'; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    g.font = `400 12px ${BDF}`; g.fillStyle = '#fff'; g.fillText(r + 1, x, y + .5);
    UI.hits.push({x, y, r: 18, site: sid});
  });
  if (UI.pending) UI.pending.more.forEach(sid => {
    const st = SITES[sid], x = X(st.x / 1000), y = Y(st.y / 1000);
    const pk = UI.pick === sid;
    g.beginPath(); g.arc(x, y, pk ? 10 : 6, 0, 6.3); g.fillStyle = pk ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.55)'; g.fill(); g.lineWidth = pk ? 2.5 : 1.2; g.strokeStyle = pk ? '#fff' : '#17150c'; g.stroke();
    if (pk && UI.siteOpts?.[sid]) pill(g, x, y - 22, UI.siteOpts[sid], '#e8c14e', '#17150c', 2, {site: sid});
    UI.hits.push({x, y, r: 9, site: sid});
  });
  // operations: each gang's pixel building at 2x, outlined in the owner's colour; level pips below, link-slot pips at the sides
  const zoomK = Math.max(.75, Math.min(1.25, s / 200)), ME = meCol(), WB = UI.detail === 'war' && G.phase === 'play' && !G.scoring && bossWeek() && !G.bossDone ? board() : null;
  for (const o of Object.values(G.ops)) {
    const [x, y] = P[o.site]; g.globalAlpha = UI.focus != null && o.nb !== UI.focus ? .3 : 1;
    const isT = tg && tg.ops.includes(o.site), w = spr(g, 'icons', opIcon(CARDS[o.card].op, G.gang), x, y, opScale(s), isT ? '255,255,255' : ME), r = w ? w / 2 : 11 * zoomK;
    if (!w) { g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fillStyle = '#11140f'; g.fill(); g.lineWidth = 2.2; g.strokeStyle = isT ? '#fff' : `rgb(${ME})`; g.stroke(); glyph0(g, opGlyph(o.card), x, y, r * 1.15, '#f4f6f8', 2.6); }   // until the art loads
    if (WB) { const b = WB.bySite[o.site], v = Rules.stat(WB, b, 'atk') + RT.war.defW * Rules.stat(WB, b, 'def'); pillNow(g, x, y - r - 12, '+' + num(v), '#3f9a4b', '#fff'); }   // war breakdown open: what each operation adds to your total
    if (UI.sel !== null && G.hand[UI.sel] === o.card) { g.beginPath(); g.arc(x, y, r + 5, 0, 6.3); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 3; g.stroke(); }
    if (UI.inspect?.nb === o.nb && !tg) { g.beginPath(); g.arc(x, y, r + 4, 0, 6.3); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.5; g.stroke(); }
    { const cap = RULES.lvlCap, top = o.lvl >= cap, K = UI.auto || 1, p5 = 5 * K; for (let q = 0; q < cap; q++) { const px0 = x + (q - (cap - 1) / 2) * 7 * K - p5 / 2, py0 = y + r + 2; g.fillStyle = '#05070a'; g.fillRect(px0 - 1, py0 - 1, p5 + 2, p5 + 2); g.fillStyle = q < o.lvl ? (top ? '#ffd34e' : '#9ff0a8') : '#2a2f37'; g.fillRect(px0, py0, p5, p5); } }  // level pips
    { const sl = !UI.nightOn && curCalc().slots?.[o.site]; if (sl) [[sl[0], sl[1], -1, '#b48cff'], [sl[2], sl[3], 1, '#e8c14e']].forEach(([m, u, side, c]) => { for (let q = 0; q < m; q++) { const K = UI.auto || 1, px0 = x + side * (r + 4 * K), py0 = y + (q - (m - 1) / 2) * 6 * K; g.beginPath(); g.arc(px0, py0, 2.2 * K, 0, 6.3); g.fillStyle = q < u ? c : '#05070a'; g.fill(); g.lineWidth = 1; g.strokeStyle = c; g.stroke(); } }); }   // link slots: in on the left, out on the right; filled = used
    if (!UI.nightOn && CARDS[o.card].op === 'stash' && !curCalc().links.some(l => +l[0] === +o.site && l[2] === 'sell')) { const K = UI.auto || 1, bx = x - r * .85, by = y - r * .85; g.beginPath(); g.arc(bx, by, 5.5 * K, 0, 6.3); g.fillStyle = '#0b0d10'; g.fill(); g.strokeStyle = '#8a919c'; g.lineWidth = 1.2 * K; g.stroke(); g.beginPath(); g.moveTo(bx - 3 * K, by); g.lineTo(bx - 1 * K, by); g.moveTo(bx + 1 * K, by); g.lineTo(bx + 3 * K, by); g.strokeStyle = '#c8cdd6'; g.lineWidth = 1.6 * K; g.stroke(); g.beginPath(); g.moveTo(bx - 2.5 * K, by + 2.5 * K); g.lineTo(bx + 2.5 * K, by - 2.5 * K); g.strokeStyle = '#ff6a5a'; g.lineWidth = 1.4 * K; g.stroke(); }   /* a Stash with no seller: a broken-link mark until one links */
    if (o.upg.length) { g.beginPath(); g.arc(x + r * .8, y - r * .8, 4.5, 0, 6.3); g.fillStyle = CLS.upg[1]; g.fill(); g.strokeStyle = '#05070a'; g.lineWidth = 1; g.stroke(); }
    const it = G.intents.find(x => x.site === o.site && !x.cancelled && !x.done) || null;
    if (it) { const c = it.who === 'TF' ? (Math.floor(performance.now() / 300) % 2 ? '#ff4b4b' : '#4b8bff') : '#ff4b4b'; g.beginPath(); g.arc(x, y - r - 11, 10, 0, 6.3); g.fillStyle = '#0b0d0c'; g.fill(); g.strokeStyle = c; g.lineWidth = 2; g.stroke(); moveIcon(g, it.kind, x, y - r - 11, 11, c); }
    if (isT && UI.opts['o' + o.site]) pill(g, x, y + r + 18, UI.opts['o' + o.site], '#e8c14e', '#17150c', 1.5, {op: o.site});
    UI.hits.push({x, y, r: r + 6, op: o.site});
  }
  g.globalAlpha = 1;
  { const tgR = tg?.rops || [], THEM = themCol();  // the rival's spots: its own buildings, outlined in its colour, a pip per level
    for (const rp of Object.values(G.rops || {})) { if (!P[rp.site]) continue; g.globalAlpha = UI.focus != null && rp.nb !== UI.focus ? .3 : 1; const [x, y] = P[rp.site], isT = tgR.includes(rp.site);
      const w = spr(g, 'icons', opIcon(RIVALOP[rp.kind], G.rival), x, y, opScale(s), isT ? '255,255,255' : THEM), rr = w ? w / 2 : 8 * zoomK;
      if (!w) { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#10161a'; g.fillRect(-rr, -rr, 2 * rr, 2 * rr); g.lineWidth = 2; g.strokeStyle = `rgb(${THEM})`; g.strokeRect(-rr, -rr, 2 * rr, 2 * rr); g.restore(); }   // until the art loads
      for (let q = 0; q < rp.lvl; q++) { g.fillStyle = `rgb(${THEM})`; g.strokeStyle = '#0b0d0c'; g.lineWidth = 1; g.fillRect(x - (rp.lvl - 1) * 4 + q * 8 - 2.5, y + rr + 2, 5, 5); g.strokeRect(x - (rp.lvl - 1) * 4 + q * 8 - 2.5, y + rr + 2, 5, 5); }
      if (isT && UI.opts['r' + rp.site]) pill(g, x, y - rr - 16, UI.opts['r' + rp.site], '#e8c14e', '#17150c', 2, {rop: rp.site});
      UI.hits.push({x, y, r: rr + 6, rop: rp.site}); } g.globalAlpha = 1; }
  if (NA.live()) for (const f of UI.fx) if (performance.now() >= f.t0) { if (f.runner) NA.parcel(g, m, f, performance.now()); else if (f.street) NA.clash(g, m, f, performance.now()); }
  if (UI.stashTot) for (const sid in UI.stashTot) { const st = SITES[sid]; if (st) pillNow(g, X(st.x / 1000), Y(st.y / 1000) - 26, '+' + fmt(UI.stashTot[sid]), '#e8c14e', '#17150c'); }
  for (const f of UI.fx) if (f.war && !f.nopill && performance.now() >= f.t0) { const k = (performance.now() - f.t0) / f.dur; if (k >= .95) continue; const m = f.war.meet, x = X(m.x), y = Y(m.y) - (f.street ? 82 : 30);
    if (k < .78) { if (!f.street) pillNow(g, x, y, f.m > 0 ? `+${num(f.m)}` : num(f.m), '#e8c14e', '#17150c'); }
    else pillNow(g, x, y, f.boss ? (f.win ? 'WON' : 'LOST') : f.who === 'me' ? (f.win ? 'TAKEN' : 'REPELLED') : (f.win ? 'HELD' : 'LOST'), f.win ? '#3f9a4b' : '#c4302b', '#fff'); }
  const NIGHT = G.night || UI.nightOn;  // at night only your lit spots, rival spots and the action stay
  // heat: one to five flames under each hot neighbourhood's name; faint flames show where it lands at week's end
  if ((G.phase === 'play' || G.phase === 'setup') && !NIGHT) { const bh = curCalc(), sc = CVS();
    for (const i of IDS) { if ((tg && tg.nbs.includes(i)) || (UI.focus != null && i !== UI.focus)) continue; const h = Math.min(RULES.heatMax, Math.round(G.nb[i].heat)), e = G.nb[i].owner === 'me' ? heatPeak(i, bh) : h, m = Math.max(h, e);   /* faint flames: where heat peaks tonight, the level the police act on */ if (m < 1) continue;
      const n = NBD[i], x = X(n.c[0] / 1000), y = Y(n.c[1] / 1000) + 17 * sc; flames(g, x, y, h, m, sc); UI.hits.push({x, y, r: (5 * m + 10) * sc, heat: i}); } }
  // the rival's strength on its turf next to yours
  const H = held();
  if (!NIGHT) for (const i of IDS) if (G.nb[i].owner === 'oc' && H.some(j => adj(j).has(i)) && !(tg && tg.nbs.includes(i))) { const n = NBD[i]; { const px0 = X(n.c[0] / 1000), py0 = Y(n.c[1] / 1000); g.beginPath(); g.arc(px0 - 13, py0, 10, 0, 6.3); g.fillStyle = '#3a1210'; g.fill(); g.strokeStyle = '#ff6b5e'; g.lineWidth = 1.6; g.stroke(); spr(g, 'icons', 'rival_' + G.rival, px0 - 13, py0, 1) || glyph(g, 'fist', px0 - 13, py0, 13, '#ffb3ab', 2.2); g.font = `400 13px ${BDF}`; g.fillStyle = '#ffd2cc'; g.textAlign = 'left'; g.strokeStyle = '#0b0d0c'; g.lineWidth = 3; const oc = ocDef(i).toFixed(0); g.strokeText(oc, px0, py0 + .5); g.fillText(oc, px0, py0 + .5); g.textAlign = 'center'; } }
  // threats: an icon on the neighbourhood or site; tap it for the details; off-screen ones wait at the edge, pointing
  { const E = {t: UI.edge?.t || 40, b: innerHeight - 8}, Wd = innerWidth;  /* the whole screen counts: the hand covers only its corner */
    G.intents.forEach((it, k) => { if (!it || it.done || it.cancelled || it.kind === 'Quiet' || it.nb == null || (NIGHT ? UI.nowK !== k : (UI.intShown && !UI.intShown(k)))) return;
      const n = NBD[it.nb]; let x, y; if (it.site != null && P[it.site]) { [x, y] = P[it.site]; y -= 22; } else { x = X(n.c[0] / 1000); y = Y(n.c[1] / 1000) + 20; }
      const lo = E.t + 16, hi = E.b - 16, off = x < 16 || x > Wd - 16 || y < lo || y > hi, cx = Math.max(16, Math.min(Wd - 16, x)), cy = Math.max(lo, Math.min(hi, y)), ang = Math.atan2(y - cy, x - cx); x = cx; y = cy;
      const tf = it.who === 'TF', c = tf ? (Math.floor(performance.now() / 300) % 2 ? '#ff4b4b' : '#4b8bff') : '#ff4b4b', big = UI.introK === k || UI.inspect?.intent === k, R0 = big ? 14 : 11, pr = QUALITY.low ? R0 + 2 : R0 + 4 * Math.sin(performance.now() / 200);
      g.beginPath(); g.arc(x, y, pr + 6, 0, 6.3); g.strokeStyle = tf ? 'rgba(120,160,255,.4)' : 'rgba(255,75,75,.4)'; g.lineWidth = 2; g.stroke();
      if (off) { g.save(); g.translate(x, y); g.rotate(ang); g.beginPath(); g.moveTo(R0 + 9, 0); g.lineTo(R0 + 2, -5); g.lineTo(R0 + 2, 5); g.closePath(); g.fillStyle = c; g.fill(); g.restore(); }
      g.beginPath(); g.arc(x, y, R0, 0, 6.3); g.fillStyle = '#0b0d0c'; g.fill(); g.strokeStyle = c; g.lineWidth = 2.2; g.stroke(); moveIcon(g, it.kind, x, y, R0 * 1.2, c);
      UI.hits.push({x, y, r: 22, intent: k}); if (!QUALITY.low || tf) ambient(); });
    if (!NIGHT) { const b = curCalc(); for (const i of held()) { if (heatPeak(i, b) < raidAt()) continue;   // raid risk: heat heading to 5
      const n = NBD[i], x = X(n.c[0] / 1000) + 26, y = Y(n.c[1] / 1000) + 20; if (x < 16 || x > Wd - 16 || y < E.t + 16 || y > E.b - 16) continue;
      const c = Math.floor(performance.now() / 300) % 2 ? '#ff4b4b' : '#4b8bff'; g.beginPath(); g.arc(x, y, 11, 0, 6.3); g.fillStyle = '#0b0d0c'; g.fill(); g.strokeStyle = c; g.lineWidth = 2.2; g.stroke(); glyph(g, 'badge', x, y, 13, c, 2.4);
      UI.hits.push({x, y, r: 20, raid: i}); ambient(); } } }
  const tn = performance.now(); UI.fx = UI.fx.filter(f => tn - f.t0 < (f.dur || 1300));
  try { linkLabels(g, X, Y, tn); } catch (e) { console.error(e); }
  { const p = UI.linkPop, k = p ? (tn - p.t0) / POP_MS : -1; if (k >= 0 && k < 1 && G.ops[p.site] && !curCalc().links.some(l => +l[0] === +p.site || +l[1] === +p.site)) { const st = SITES[p.site]; g.globalAlpha = k > .7 ? (1 - k) / .3 : 1; pillNow(g, X(st.x / 1000), Y(st.y / 1000) - 24, 'no link yet', '#9aa3ad', '#0b0d10'); g.globalAlpha = 1; } }   // placed alone: nothing in reach to link to
  for (const f of UI.fx) if (f.label && f.nb != null && tn >= f.t0) { const k = (tn - f.t0) / f.dur, n = NBD[f.nb]; g.globalAlpha = Math.min(1, 3 * (1 - k)); g.font = `400 12px ${BDF}`; g.lineWidth = 3.5; g.strokeStyle = '#0b0d0c'; const ty = Y(n.c[1] / 1000) - 8 - 26 * Math.sqrt(k), tx = X(n.c[0] / 1000) + (f.blob === '190,90,230' ? 0 : 0); const ly = ty + (f.blob === '190,90,230' ? 16 : 0), lc = f.blob === '190,90,230' ? '#e2b0ff' : '#ffb27a'; iconText(g, f.label, tx, ly, lc, 13, 1); g.globalAlpha = 1; }
  for (const f of UI.fx) if (f.raid && tn >= f.t0 + f.dur * .55) { const st = SITES[f.site], k = (tn - f.t0) / f.dur; g.globalAlpha = Math.min(1, 3 * (1 - k)); g.font = `400 15px ${BDF}`; g.lineWidth = 4; g.strokeStyle = '#0b0d0c'; const x = X(st.x / 1000), y = Y(st.y / 1000) - 26; g.strokeText('RAID', x, y); g.fillStyle = '#ff5a52'; g.fillText('RAID', x, y); g.globalAlpha = 1; }
  const used = [];   // pop-up texts already drawn this frame, so close ones stack instead of overlapping
  for (const f of UI.fx) { if (f.site == null || tn < f.t0 || f.raid) continue;
    const k = (tn - f.t0) / (f.dur || 1300), st = SITES[f.site] || f.dead, [x, y] = P[f.site] || [X(st.x / 1000), Y(st.y / 1000)];
    if (f.ring) { g.beginPath(); g.arc(x, y, 12 + 30 * k, 0, 6.3); g.lineWidth = 3 * (1 - k); g.strokeStyle = f.ring === 2 ? `rgba(255,120,110,${1 - k})` : `rgba(255,255,255,${1 - k})`; g.stroke(); }
    g.globalAlpha = Math.min(1, 3 * (1 - k)); g.font = `400 ${f.big ? 16 : 13}px ${BDF}`; g.lineWidth = 3.5; g.strokeStyle = '#0b0d0c';
    let ty = y - 20 - 34 * Math.sqrt(k); if (f.text) { const w = 8 * String(f.text).length; while (used.some(u => Math.abs(u[0] - x) < (u[2] + w) / 2 + 4 && Math.abs(u[1] - ty) < 15)) ty -= 15; used.push([x, ty, w]); }
    iconText(g, f.text, x, ty, f.col, f.big ? 16 : 13, 1); g.globalAlpha = 1; }
  placePeek();
  flushPills(g);
  if (UI.fx.length) (window.CityMap?.redrawOverlay || window.CityMap?.redraw)?.call(window.CityMap);  // effects need only the cheap overlay pass
}
const short = t => t.length > 22 ? t.slice(0, 21) + '…' : t;
const GLYPH = {  // 24x24 stroke paths: the stand-ins shown until the pixel icons (art/stats11.png) load, and for the drawn card stand-ins
  chain: 'M9.5 14.5l5-5 M10.5 7.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8 M13.5 16.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8',
  pkg: 'M3.5 8.5h17v11.5h-17z M3.5 8.5l2.5-4.5h12l2.5 4.5 M10 4v8h4V4',
  sword: 'M20 4L9.5 14.5 M20 4h-4.5 M20 4v4.5 M6.5 11.5l6 6 M8.5 15.5L4 20',
  flame: 'M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.2-3.7 2.3-4.8.3 1.8 1.2 2.6 2.2 2.8C11 9 11.4 6 12 3z',
  fist: 'M7 11V7.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V11m0-3.5a1.5 1.5 0 0 1 3 0V12m0-2a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6v-2l2-1',
  hit: 'M12 2l2 6 6-2-4 5 5 4-6 .5L14 22l-2-6-2 6-1-6.5-6-.5 5-4-4-5 6 2z',
  cash: 'M12 3v18M16.5 7.5C16 5.8 14.3 5 12 5c-2.5 0-4.5 1.2-4.5 3.3 0 4.7 9 2.7 9 7.4 0 2.1-2 3.3-4.5 3.3-2.4 0-4.2-.9-4.7-2.8',
  plus: 'M12 5v14M5 12h14',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  badge: 'M12 2l7 3v6c0 5-3.2 8.8-7 11-3.8-2.2-7-6-7-11V5zm0 6l1.2 2.5 2.8.4-2 2 .5 2.8-2.5-1.3-2.5 1.3.5-2.8-2-2 2.8-.4z',
  rat: 'M4 15c0-4 3.5-7 8-7 3 0 5.5 1.4 6.5 3.5L21 12l-2 1.5c0 2.5-3 4.5-7 4.5H8m-4-3c-1.5 0-2 2-1 3M16 10.5h.01',
  house: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5',
  flask: 'M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.5-2.5L14 9V3M7 15h10',
  shop: 'M3 9l1.5-5h15L21 9M3 9v1.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9M3 9h18M5 12.5V20h14v-7.5',
  corner: 'M12 2v20M2 12h20M5 5l3 3M16 16l3 3',
  car: 'M3 16v-3l2-5h14l2 5v3H3zm2 0v2m14-2v2M7 13h.01M17 13h.01',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zm0 0l9 4 9-4M12 11v10',
  note: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  van: 'M2 7h12v10H2zm12 3h4l4 4v3h-8M6 19.5a1.5 1.5 0 1 0 0-.01M18 19.5a1.5 1.5 0 1 0 0-.01',
  shield: 'M12 2l8 3v6c0 5.2-3.4 9-8 11-4.6-2-8-5.8-8-11V5z',
  stack: 'M3 5h18v5H3zM10 7.5h4M4 13h17M5 16h16M6 19h15',
  feed: 'M3 12h13M11 6l6 6-6 6M21 5v14',
  repeat: 'M17 2l3 3-3 3M3 11V9a4 4 0 0 1 4-4h13M7 22l-3-3 3-3M21 13v2a4 4 0 0 1-4 4H4',
  mult: 'M6 6l12 12M18 6L6 18',
  up: 'M12 20V5M5 12l7-7 7 7',
  drop: 'M12 3c3 4.5 6 8 6 11.5a6 6 0 0 1-12 0C6 11 9 7.5 12 3z',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 3.2a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z',
  flag: 'M5 21V4m0 0h12l-2.5 4 2.5 4H5',
  slots: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  cards: 'M8 3h11v15H8zM5 6v15h11',
  swap: 'M4 8h13l-3-3M20 16H7l3 3',
  week: 'M4 19h16M7 16V11M12 16V7M17 16v-3',
};
const P2D = {}; const gp = k => P2D[k] || (P2D[k] = new Path2D(GLYPH[k]));
function glyph(g, k, x, y, size, col, w = 2.2) { if (spr(g, 'stats', k, x, y, size >= 20 ? 2 : 1)) return; if (!GLYPH[k]) return;   // the pixel icon; the stroke path until it loads
  const sz = Math.round(size * 2) / 2, pd = w + 2, c = sprite(`g|${k}|${sz}|${col}|${w}`, sz + 2 * pd, sz + 2 * pd, q => glyph0(q, k, sz / 2 + pd, sz / 2 + pd, sz, col, w)); g.drawImage(c, x - c.w / 2, y - c.h / 2, c.w, c.h); }
function glyph0(g, k, x, y, size, col, w = 2.2) { if (!GLYPH[k]) return; g.save(); g.translate(x - size / 2, y - size / 2); g.scale(size / 24, size / 24); g.strokeStyle = col; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.stroke(gp(k)); g.restore(); }
const svg = (k, cls = '') => ARTMETA.stats[k] ? spHTML(k, cls) : `<svg class="gl ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPH[k]}"/></svg>`;
const TOK = {'🔥': 'flame', '📦': 'pkg', '⛓': 'chain', '⚔': 'sword', '🛡': 'shield'}, TOKRE = /(🔥|📦|⛓|⚔|🛡)/u;
const iconWords = t => String(t).replace(/\uFE0F/g, '').replace(/(\d[\d.,½]*)\s*units?\b/gi, '$1📦').replace(/\bunits?\b/gi, '📦').replace(/(\d+)\s*links?\b/gi, '$1⛓').replace(/\blinks?\b(?![a-z])/gi, '⛓');   // "units" → package, "link" → chain, everywhere they're shown
const iconize = t => iconWords(t).split(TOKRE).map(p => TOK[p] ? svg(TOK[p], p === '🔥' ? 'fl' : 'ic') : p).join('');  // tokens → drawn icons in HTML
const iconW = (g, t, iw) => iconWords(t).split(TOKRE).reduce((a, p) => a + (TOK[p] ? iw : g.measureText(p).width), 0);
function iconText(g, t, cx, y, col, iw, stroke = 0) {   // centred text with icon tokens drawn as glyphs (canvas)
  const parts = iconWords(t).split(TOKRE); let x = cx - iconW(g, t, iw) / 2; const al = g.textAlign; g.textAlign = 'left';
  for (const p of parts) { if (!p) continue; if (TOK[p]) { if (!spr(g, 'stats', TOK[p], x + iw / 2, y, 1)) { if (stroke) glyph0(g, TOK[p], x + iw / 2, y, iw - 1, '#0b0d0c', 2.4 + stroke); glyph0(g, TOK[p], x + iw / 2, y, iw - 1, col, 2.4); } x += iw; continue; }
    if (stroke) g.strokeText(p, x, y); g.fillStyle = col; g.fillText(p, x, y); x += g.measureText(p).width; }
  g.textAlign = al; }
const OP_GLYPH = {lab: 'flask', stash: 'house', corner: 'corner', front: 'shop', crew: 'fist'}, OPGLYPH = {};
for (const [n, c] of Object.entries(Rules.C)) if (c.op) OPGLYPH[n] = OP_GLYPH[c.op];
const GANG_GLYPH = {cartel: {stash: 'box', corner: 'corner'}, family: {stash: 'house', front: 'shop'}};   // the Cartel's Drop House is crates, the Family's places are homes and shops
const opGlyph = card => GANG_GLYPH[G?.gang]?.[CARDS[card]?.op] || OPGLYPH[card] || 'box';
const MOVEGLYPH = {Push: 'fist', Hit: 'hit', Undercut: 'cash', Expand: 'plus', Stakeout: 'eye', Warrant: 'badge', Flip: 'rat'}, MOVEICON = {Push: 'push', Hit: 'hit', Warrant: 'warrant'};
const moveIcon = (g, kind, x, y, size, col) => (MOVEICON[kind] && spr(g, 'icons', MOVEICON[kind], x, y, 1)) || glyph(g, MOVEGLYPH[kind] || 'hit', x, y, size, col, 2.4);
const SPR = new Map(), DPRc = () => Math.min(3, window.devicePixelRatio || 1);
function sprite(key, w, h, draw) { let c = SPR.get(key); if (!c) { if (SPR.size > 600) SPR.clear(); const d = DPRc(); c = document.createElement('canvas'); c.width = Math.ceil(w * d); c.height = Math.ceil(h * d); const x = c.getContext('2d'); x.scale(d, d); draw(x); c.w = w; c.h = h; SPR.set(key, c); } return c; }
const opScale = s => { const k = UI.auto || 1; return (s / k < 220 ? 1.5 : 2) * k; };   // pixel buildings a little smaller on the whole-district view, where markers crowd; bigger on big screens   // pixel buildings a little smaller on the whole-district view, where markers crowd
function markerPos(X, Y, s) {  // screen positions of operation and rival markers, nudged apart where they'd overlap
  const min = 18 * opScale(s) + 4, P = {}, ids = [...Object.keys(G.ops), ...Object.keys(G.rops || {})];
  for (const id of ids) { const st = SITES[id]; if (st) P[id] = [X(st.x / 1000), Y(st.y / 1000)]; }
  const ks = Object.keys(P), half = min / 2, sc = CVS();
  const boxes = IDS.map(i => { const n = NBD[i], x = X(n.c[0] / 1000), y = Y(n.c[1] / 1000), w = n.name.length * 4.6 * sc + 6; return [x - w - half, y - 12 * sc - half, x + w + half, y + (G.nb[i].heat ? 30 : 12) * sc + half]; });   // each neighbourhood's name and heat flames
  const apart = () => { for (let a = 0; a < ks.length; a++) for (let b = a + 1; b < ks.length; b++) {
    const p = P[ks[a]], q = P[ks[b]], dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy); if (d >= min) continue;
    const ux = d > .01 ? dx / d : 1, uy = d > .01 ? dy / d : 0, push = (min - d) / 2; p[0] -= ux * push; p[1] -= uy * push; q[0] += ux * push; q[1] += uy * push; } };
  const offLabels = () => { for (const k of ks) { const p = P[k]; for (const r of boxes) if (p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3]) p[1] = p[1] - r[1] < r[3] - p[1] ? r[1] : r[3]; } };   // step off a label, up or down, whichever is nearer
  for (let it = 0; it < 4; it++) { apart(); if (it > 1 && s >= 40) offLabels(); }
  return P;
}
function flames(g, x, y, h, m, sc) {  /* h lit flames, up to m with the faint ones still to come; colour by how close to a raid */
  const w = 12 * sc, x0 = x - (m - 1) * w / 2, col = m >= raidAt() ? '#ff4b3b' : m >= RULES.warrantHeat ? '#ff8a3d' : '#ffc27a';
  g.fillStyle = m >= raidAt() ? 'rgba(110,18,14,.9)' : m >= RULES.warrantHeat ? 'rgba(90,44,10,.88)' : 'rgba(11,13,12,.78)'; g.beginPath(); g.roundRect(x0 - 7 * sc, y - 7.5 * sc, (m - 1) * w + 14 * sc, 15 * sc, 3); g.fill();
  for (let q = 0; q < m; q++) { g.globalAlpha = q < h ? 1 : .35; glyph(g, 'flame', x0 + q * w, y, 11 * sc, q < h ? col : '#ffc27a', 2.2); } g.globalAlpha = 1; }
function pill(g, x, y, t, bg, fg, pri = 1, tgt = null) { if (UI.pq) { UI.pq.push([g, x, y, t, bg, fg, pri, tgt]); return; } pillNow(g, x, y, t, bg, fg); }
const PW = new Map(), MC = document.createElement('canvas').getContext('2d');
function flushPills(g) {  // place each label where it overlaps nothing already placed and no marker; try nearby spots before giving up
  const Q = (UI.pq || []).sort((a, b) => b[6] - a[6]); UI.pq = null; const placed = [], marks = UI.hits.filter(h => h.op != null || h.rop != null);
  const hitsAny = (x0, y0, x1, y1) => placed.some(r => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) || marks.some(h => { const cx = Math.max(x0, Math.min(h.x, x1)), cy = Math.max(y0, Math.min(h.y, y1)); return Math.hypot(cx - h.x, cy - h.y) < h.r - 5; });
  for (const [g2, x, y, t, bg, fg, pri, tgt] of Q) {
    const sc = CVS(), wk = t + '|' + sc; let w = PW.get(wk); if (w == null) { MC.font = `400 ${Math.round(11 * sc)}px ${BDF}`; w = iconW(MC, t, 12 * sc) + 30 * sc; if (PW.size > 800) PW.clear(); PW.set(wk, w); } const h = 20 * sc;
    let best = null; for (const [dx, dy] of [[0, 0], [0, -21], [0, 21], [w * .55, -21], [-w * .55, -21], [w * .55, 21], [-w * .55, 21], [w * .6, 0], [-w * .6, 0], [0, -42], [0, 42]]) { const cx = x + dx, cy = y + dy; if (!hitsAny(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)) { best = [cx, cy]; break; } }
    if (!best && pri < 2) continue;  // a background label with no room is skipped, never stacked
    const [px, py] = best || [x, y]; placed.push([px - w / 2, py - h / 2, px + w / 2, py + h / 2]);
    if (tgt) UI.hits.push(Object.assign({x: px, y: py, r: w / 2, rect: [px - w / 2 - 4, py - h / 2 - 5, px + w / 2 + 4, py + h / 2 + 5]}, tgt));  // the label taps through to what it describes
    if (best && (px !== x || py !== y)) { g2.strokeStyle = 'rgba(255,255,255,.35)'; g2.lineWidth = 1; g2.beginPath(); g2.moveTo(x, y); g2.lineTo(px, py); g2.stroke(); }
    pillNow(g2, px, py, t, bg, fg);
  }
}
function pillNow(g, x, y, t, bg, fg) {  // cached: the text is laid out once per label, then stamped each frame
  const sc = CVS(), key = `p|${t}|${bg}|${fg}|${sc}`; let c = SPR.get(key);
  if (!c) { const m = document.createElement('canvas').getContext('2d'); m.font = `400 ${Math.round(11 * sc)}px ${BDF}`; const w = iconW(m, t, 12 * sc) + 14;
    c = sprite(key, w + 2, Math.ceil(21 * sc), q => pill0(q, (w + 2) / 2, 10.5 * sc, t, bg, fg)); }
  g.drawImage(c, x - c.w / 2, y - c.h / 2, c.w, c.h);
}
function pill0(g, x, y, t, bg, fg) {
  const sc = CVS(); g.font = `400 ${Math.round(11 * sc)}px ${BDF}`; const iw = 12 * sc, w = iconW(g, t, iw) + 14;
  g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - 9.5 * sc, w, 19 * sc, 4); g.fill(); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.stroke();
  iconText(g, t, x, y + .5, fg, iw); }

try { document.fonts.ready.then(() => { SPR.clear(); PW.clear(); window.CityMap?.redraw?.(); }); } catch (_) {}  // labels laid out before the pixel font arrived are redrawn with it
window.GameNight = null;
window.GameWorld = world;
window.GameUnder = under;
window.GameScreen = (g, m) => { screen(g, m); if (D && G && !UI.city) try { hoodNames(g, m); } catch (e) { console.error(e); } };
window.GameTap = (x, y, px, py, nb) => { UI.tapCtx = {x: px, y: py}; try { return gameTap(x, y, px, py, nb); } finally { UI.tapCtx = null; } };
function gameTap(x, y, px, py, nb) {  // world km, screen px, neighbourhood index under the tap
  if (!G && UI.city) { if (IDS.includes(nb) && !UI.entering) enterDistrict(); return true; }
  if (!G) return false;
  if (G.phase === 'setup') { const q = UI.nameHits?.find(q => px > q[0] && px < q[2] && py > q[1] && py < q[3] && (nb == null || nb < 0 || !IDS.includes(nb))); if (q) nb = q[4]; }   // a name in the margin picks its neighbourhood
  { const ih = G.phase === 'play' && UI.hits?.filter(h => h.intent != null && Math.hypot(h.x - px, h.y - py) <= h.r).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0];
    if (ih) { UI.inspectAt = {x: ih.x, y: ih.y}; clickIntent(ih.intent); return true; } }  /* a threat icon: its details, or play the selected card on it */
  { const rh = UI.sel === null && UI.hits?.find(h => h.raid != null && Math.hypot(h.x - px, h.y - py) <= h.r);
    if (rh) { toastAt(`<b>Raid risk</b> in ${NBD[rh.raid].name}: heat reaches ${raidAt()} this week. ${raidP() >= .5 ? 'Half the time' : 'A quarter of the time'} the police raid it and its two highest operations drop a level. Bribe or Lie Low to cool it.`, px, py); return true; } }
  { const fh = UI.sel === null && UI.hits?.find(h => h.heat != null && Math.hypot(h.x - px, h.y - py) <= h.r);
    if (fh) { const i = fh.heat, h = Math.round(G.nb[i].heat), b = curCalc(), e = G.nb[i].owner === 'me' ? heatPeak(i, b) : h; toastAt(`<b>Heat ${h}/${RULES.heatMax}</b> in ${NBD[i].name}${e !== h ? ` → ${e} tonight, then cools to ${G.nb[i].owner === 'me' ? hv(heatEnd(i, b)) : h}` : ''}<br>Warrants from ${RULES.warrantHeat}, raids at ${raidAt()}.`, fh.x, fh.y); return true; } }
  if (G.phase === 'play' && UI.sel === null && !UI.pending) {
    if (UI.focus != null && nb !== UI.focus) { UI.focus = null; UI.inspect = null; UI.lastTap = null; camHome(); render(); return true; }  // tap the dimmed area: back to the whole district
    const now = performance.now(), lt = UI.lastTap; UI.lastTap = {nb, t: now, px, py};
    if (lt && lt.nb === nb && NBD[nb] && now - lt.t < 350 && Math.hypot(px - lt.px, py - lt.py) < 40) { UI.lastTap = null; UI.focus = nb; UI.inspect = {nb}; camNb(nb, 1.2); render(); return true; }  // double tap: focus it
  }
  const inRect = h => h.rect && px >= h.rect[0] && px <= h.rect[2] && py >= h.rect[1] && py <= h.rect[3];
  const near = UI.hits.filter(h => h.rect ? inRect(h) : Math.hypot(h.x - px, h.y - py) <= h.r).sort((a, b) => (b.rect ? 1 : 0) - (a.rect ? 1 : 0) || Math.hypot(a.x - px, a.y - py) / a.r - Math.hypot(b.x - px, b.y - py) / b.r);
  for (const h of near) {
    if (h.site != null) return GameTapSite(h.site);
    if (h.op != null && GameTapOp(h.op)) return true;
    if (h.rop != null && GameTapRop(h.rop)) return true;
    if (h.nb != null) return GameTapNb(h.nb);
  }
  if (UI.pending && nb !== UI.pending.nb) { UI.pending = null; UI.pick = null; }
  return GameTapNb(nb);
}

/* ---------- framing ---------- */
/* ---- boot: map hooks, insets, menu, boot ---- */
UI.lock = () => { window.CityMap?.setFocus?.(IDS, {margin: .4, pad: 1.08}); };
UI.fit = (focus) => {
  if (!window.CityMap) return;
  if (focus == null) { if (window.__map) camHome(700, false); else if (window.GameFit) window.GameFit(); return; }   // the whole district, as at the start
  camNb([focus, ...ADJL[focus]], 1.15);
};
UI.zoomTo = i => camFrame(nbBox(i), {pad: 1.15, maxS: 420 * (UI.auto || 1), avoid: $('gInfo')});   // a tapped neighbourhood, whole, in the space the panel and hand leave free
UI.zoomSel = i => camFrame(nbBox(i), {pad: 1.1, maxS: 420 * (UI.auto || 1), avoid: $('gChoose')});  // a card in hand and a hood picked: the hood nearly fills the free space
let lastIns = '';
function syncInsets() {  // tell the map what our bars and sheets cover, so it frames inside the rest
  const top = Math.round($('gTop').getBoundingClientRect().bottom) + 4;
  const gb = $('gBottom'), on = gb.getBoundingClientRect().height > 0, sc = UI.scale || 1, left = on ? Math.round((parseFloat(getComputedStyle(gb).paddingLeft) + Math.min(600, Math.max(360, innerWidth / sc * .5))) * sc) + 8 : 0, bottom = 8;  /* the hand's corner at its widest, so the frame doesn't shift as cards come and go */
  UI.insLeft = left; if (UI.camLock) return false;  // the night sets its own frame
  const k = `${top},${bottom},${left}`; if (k === lastIns || !window.CityMap?.setInsets) return false;
  const was = +(lastIns.split(',')[2] || -1); lastIns = k; window.CityMap.setInsets({top, bottom, left});
  if (was !== left && G && (G.phase === 'play' || G.phase === 'setup') && !UI.focus) setTimeout(() => camHome(was < 0 ? 0 : 500), 0);  /* the corner changed: frame the district again */
  return true;
}
/* ---------- wiring ---------- */
$('gIntents').onclick = e => { const b = e.target.closest('[data-k]'); if (b) clickIntent(+b.dataset.k); };
$('gEnd').onclick = () => doEndWeek(false);
$('gPlace').onclick = () => placeSel();
{ const bl = document.querySelector('#gBottom .bl'); if (bl) bl.append($('gSwap'), $('gSwapX')); $('gSwap').classList.add('deck'); $('gSwap').setAttribute('aria-label', 'Deck: tap to swap cards'); }   // the deck sits on top of the hand; Place is gone (tap, drag or the map place a card)
function placeSel() {  /* Place: play the selected card: on the site you picked, else the best of the three on offer; cards without a target play straight away */
  if (!G || G.phase !== 'play' || G.scoring || G.night || UI.swapMode) return; const k = UI.sel; if (k === null) return;
  if (!canPlay(k)) return anchored(atCard(k), () => tip(whyNot(k)));
  const c = CARDS[G.hand[k]], P = UI.pending;
  if (c.cls === 'conn') { UI.sel = null; playConn(k); return render(); }
  if (c.tgt === 'none') { UI.sel = null; anchored(atCard(k), () => playNoTarget(k)); return render(); }
  if (P && P.k === k && P.sites?.length) return GameTapSite(UI.pick ?? P.sites[0]);
  if (P && P.k === k && P.ops?.length) return GameTapOp(P.ops[0]);
  anchored(atCard(k), () => tip(c.cls === 'op' ? 'Tap a neighbourhood: its three best sites light up.' : 'Tap a target on the map.')); }
$('gBottom').addEventListener('click', e => { if (!G || e.composedPath().some(n => n instanceof Element && n.matches('.card, button, a'))) return;   /* the path, not the target: a button can redraw its insides mid-click (the deck) */ if (UI.sel !== null || UI.swapMode || UI.pending) putDown(); });  /* tapping beside the hand puts the cards down and zooms back out */
UI.tips = (() => { try { return localStorage.getItem('dt_tips') === '1'; } catch (_) { return false; } })();   // Tips: guidance toasts and labels, off by default
const SCALES = [.88, 1, 1.15, 1.3];
const autoUI = () => Math.max(1, Math.min(2.4, innerWidth / 1280, innerHeight / 760));   // big screens scale the whole interface up, so a 1440p monitor looks like a laptop instead of a tiny game in a big window
const zoomMin = () => { if (UI.city || mapSrc() !== 'pixel' || !hasPixel()) return null; const v = typeof homeView === 'function' && window.__map ? homeView(false) : null; return v ? Math.round(v.s * .95) : null; };   // the pixel district: no zooming out past the whole-district view, where the art would switch to the city picture
function setLimits(s) {   // the zoom floor follows the whole-district view, which changes with the hand
  if (UI.city || mapSrc() !== 'pixel' || !hasPixel()) return; const f = Math.round(s * .95), a = UI.auto || 1; if (UI.zf === f + '|' + a) return; UI.zf = f + '|' + a; window.CityMap?.setZoomLimits?.(f, Math.round(500 * a)); }
function setScale(i) { UI.scaleI = i; UI.auto = autoUI(); UI.scale = SCALES[i] * UI.auto; document.documentElement.style.setProperty('--ui', UI.scale.toFixed(3)); fitCards(); UI.zf = null; window.CityMap?.setZoomLimits?.(zoomMin(), Math.round(500 * UI.auto)); try { localStorage.setItem('dt_scale', i); } catch (e) {} lastIns = ''; render(); window.CityMap?.redraw?.(); }
{ let v = 1; try { const t = localStorage.getItem('dt_scale'); if (t !== null && +t >= 0 && +t < 4) v = +t; } catch (e) {} setTimeout(() => setScale(v), 0); }   // always set once: the screen-size factor applies even with no saved text size
const MAPSRC = ['pixel', 'auto', 'live'], MAPNAME = {pixel: 'Pixel', auto: 'Fast', live: 'Live'};
const mapSrc = () => { try { const v = localStorage.getItem('dt_mapsrc2'); return MAPSRC.includes(v) ? v : 'pixel'; } catch (_) { return 'pixel'; } };
const mapPal = () => UI.nightOn ? 'night' : 'day';   // the pixel map's palette follows the game's night
function setMapSource(m) {   // 'pixel': the pixel-art district (palette follows day and night, the camera rests on whole-pixel zoom steps); 'auto': pre-drawn tiles when they fit, else live; the map falls back to live by itself
  try { localStorage.setItem('dt_mapsrc2', m); } catch (_) {} const CM = window.CityMap; if (!CM?.setStageSource) return;
  if (m === 'pixel') { CM.setStageSource('pixel', {palette: mapPal(), name: hasPixel() ? pixName() : CITY.folder(CITY.defaultDistrict)}); CM.setPixelSnap?.(true); }
  else { CM.setPixelSnap?.(false); CM.setStageSource(m === 'live' ? 'live' : 'auto', {name: DIST}); }
}
setMapSource(mapSrc());
const mapSrcLabel = () => { const s = window.CityMap?.getStageSource?.(); return 'Map: ' + MAPNAME[mapSrc()] + (mapSrc() !== 'live' && s?.fellBack ? ' (unavailable, live)' : ''); };
function showMenu() {
  if (!$('gModal').hidden && !UI.under && !$('gMbox').querySelector('.menu')) UI.under = {nodes: [...$('gMbox').childNodes], cls: $('gMbox').className};   // keep the open window to come back to
  modal(`<h2>${G ? 'Menu' : 'Settings'}</h2><div class="menu">${G ? '<button class="galt" id="mDeck">Deck</button><button class="galt" id="mLog">Log</button>' : ''}<button class="galt" id="mHelp">How to play</button>${G ? '<button class="galt" id="mNew">New run</button>' : ''}<button class="galt" id="mFull">${document.fullscreenElement ? 'Exit full screen' : 'Full screen'}</button><button class="galt" id="mMap">${mapSrcLabel()}</button><button class="galt" id="mNight">Map art: ${NA.on ? 'New' : 'Old'}</button><button class="galt" id="mTips">Tips: ${UI.tips ? 'On' : 'Off'}</button><button class="galt" id="mQual">Quality: ${{auto: 'Auto', high: 'High', low: 'Low'}[QUALITY.level]}</button><button class="galt" id="mScale">Text: ${['Small', 'Normal', 'Large', 'Extra large'][UI.scaleI ?? 1]}</button><button class="galt" id="mSfx">Sound effects: ${SFX.sfxName}</button><button class="galt" id="mAmb">Ambience: ${SFX.ambName}</button>${SFX.music ? `<button class="galt" id="mMus">Music: ${SFX.musName}</button>` : ''}</div><div class="btns"><button class="gbig" id="gOk">Close</button></div>`);
  $('gOk').onclick = closeModal; $('mHelp').onclick = showHelp;
  if ($('mDeck')) { $('mDeck').onclick = showDeck; $('mLog').onclick = showLog; }   // before a run (the first screen) only the settings show
  $('mScale').onclick = () => { setScale(((UI.scaleI ?? 1) + 1) % 4); $('mScale').textContent = 'Text: ' + ['Small', 'Normal', 'Large', 'Extra large'][UI.scaleI]; };
  $('mFull').onclick = () => { const d = document, el = d.documentElement; try { if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else (el.requestFullscreen || el.webkitRequestFullscreen).call(el, {navigationUI: 'hide'})?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {}))?.catch?.(() => toast('Full screen isn’t available here. Open the game in Chrome.')); } catch (e) { toast('Full screen isn’t available here. Open the game in Chrome.'); } setTimeout(() => { const b = $('mFull'); if (b) b.textContent = d.fullscreenElement ? 'Exit full screen' : 'Full screen'; }, 300); };
  $('mQual').onclick = () => { const L = ['auto', 'high', 'low'], n = L[(L.indexOf(QUALITY.level) + 1) % 3]; setQuality(n); $('mQual').textContent = 'Quality: ' + {auto: 'Auto', high: 'High', low: 'Low'}[n]; };
  $('mNight').onclick = () => { $('mNight').textContent = 'Map art: ' + (NA.toggle() ? 'New' : 'Old'); };
  $('mTips').onclick = () => { UI.tips = !UI.tips; try { localStorage.setItem('dt_tips', UI.tips ? '1' : '0'); } catch (_) {} $('mTips').textContent = 'Tips: ' + (UI.tips ? 'On' : 'Off'); render(); };
  $('mMap').onclick = () => { setMapSource(MAPSRC[(MAPSRC.indexOf(mapSrc()) + 1) % MAPSRC.length]); $('mMap').textContent = mapSrcLabel(); };
  $('mSfx').onclick = () => { $('mSfx').textContent = 'Sound effects: ' + SFX.cycleSfx(); };
  if ($('mMus')) $('mMus').onclick = () => { $('mMus').textContent = 'Music: ' + SFX.cycleMus(); };
  $('mAmb').onclick = () => { $('mAmb').textContent = 'Ambience: ' + SFX.cycleAmb(); };
  if ($('mNew')) $('mNew').onclick = () => { if ($('mNew').dataset.a) startScreen(); else { $('mNew').dataset.a = 1; $('mNew').textContent = 'Tap again to abandon this run'; } };
}
document.body.append($('gMenu')); $('gMenu').onclick = showMenu;   // the menu button floats top right, over every screen and window
$('gCityHelp').onclick = () => showHelp();
$('gCitySet').onclick = () => showMenu();
$('gSkip').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); skipNight(); });
$('gCityPlay').onclick = playDistrict;
addEventListener('resize', () => { try { fitLogo(); } catch (_) {} });
$('gInfo').addEventListener('click', e => { const oc = e.target.closest('[data-op]'); if (oc) { UI.inspect = {op: +oc.dataset.op}; render(); return; } if (e.target.closest('.x')) { UI.inspect = null; UI.setupPick = null; UI.setupGrp = null; render(); } });
$('gUndo').onclick = undo;
$('gSwap').onclick = () => {
  if (!G || G.phase !== 'play' || G.scoring) return;
  if (!G.swaps) return anchored(atCard(UI.sel ?? 0), () => tip('No swaps left this week.'));
  if (!UI.swapMode) { SFX.tap('item'); UI.swapMode = true; UI.swapSel = []; UI.sel = null; UI.pending = null; return render(); }   /* first tap: pick cards; second tap: swap them (none picked: cancel) */
  const pickd = [...UI.swapSel].sort((a, b) => b - a); UI.swapMode = false; UI.swapSel = [];
  if (!pickd.length) return render();
  const got = [];
  for (const k of pickd) { const nw = drawCards(1)[0]; if (!nw) break; const x = G.hand[k]; G.hand.splice(k, 1); G.disc.push(x); G.swaps--; got.push(nw); }
  handAdd(...got);
  UI.flipIn = got.map(x => G.hand.lastIndexOf(x)); SFX.shuffle(); tip(`Swapped for <b>${got.join('</b>, <b>')}</b>.`); render();
};
$('gSwapX').onclick = () => { UI.swapMode = false; UI.swapSel = []; render(); };
function swapToggle(k) {
  
  const i = UI.swapSel.indexOf(k); if (i >= 0) UI.swapSel.splice(i, 1); else if (UI.swapSel.length < G.swaps) UI.swapSel.push(k); else anchored(atCard(k), () => tip(`Only ${G.swaps} swap${G.swaps > 1 ? 's' : ''} left this week.`));
  render();
}
$('qBox').onclick = () => { UI.detail = UI.detail === true ? false : true; render(); };
$('xBox').onclick = () => { if (warSplash('info')) return; UI.detail = UI.detail === 'war' ? false : 'war'; render(); };
$('wBox').firstChild.replaceWith(document.createRange().createContextualFragment(svg('cal')));
const chipTip = (el, h) => { const r = el.getBoundingClientRect(); toastAt(h, r.left + r.width / 2, r.bottom); };  /* small chips, details on tap beside them */
$('wBox').onclick = e => { if (!G) return; chipTip(e.currentTarget, `<b>Week ${Math.min(G.week, RULES.weeks)} of ${RULES.weeks}</b> · quota ${fmt(quota())}<br>War weeks: ${Array.from({length: RULES.weeks}, (_, k) => k + 1).filter(w => bossWeek(w)).map(w => w === G.week ? `<b>${w}</b>` : w < G.week ? `<s>${w}</s>` : w).join(', ')}`); };
$('kBox').onclick = e => { if (!G) return; chipTip(e.currentTarget, `<b>${stk(G.cash)} stacks</b> · spend them in the shop and on extra plays`); };
$('cBox').onclick = e => { if (!G) return; const c = control(); chipTip(e.currentTarget, `<b>Control</b> · you <b class="ok">${c.nMe}</b> · ${RV().short} <b class="bad">${c.nOc}</b> · nobody ${c.n - c.nMe - c.nOc}<br>Your turf adds <b>+${(RULES.heldMult * c.nMe).toFixed(1)}</b> Mult. ${RV().short} wins at ${Math.round(RULES.ocLoseAt * 100)}%.`); };
function fitCards() { UI.cz = Math.max(1, Math.min(1.25, innerHeight * .26 / 136 / (UI.scale || 1))); document.documentElement.style.setProperty('--cz', UI.cz.toFixed(3)); }  /* hand cards never below full size; a little larger where the screen is tall */
fitCards();
$('gConns').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; e.stopPropagation(); peekCard(b.dataset.c, b); };
function peekCard(name, el) {  // the full card beside an icon; any tap closes it
  const box = $('gCard'), c = CARDS[name]; if (!box.hidden && box.dataset.peek === name) { box.hidden = true; box.dataset.peek = ''; return; }
  box.innerHTML = `<div class="ct">${cardHTML(name)}</div>`; box.style.setProperty('--tc', cardCol(name)); box.classList.add('over'); box.dataset.peek = name; box.hidden = false;
  const r = el.getBoundingClientRect(); anchorBox(box, r.left + r.width / 2, r.top);
  setTimeout(() => addEventListener('pointerdown', function off() { box.hidden = true; box.dataset.peek = ''; box.classList.remove('over'); removeEventListener('pointerdown', off, true); }, true), 0); }
$('gModal').onclick = e => { if (e.target === $('gModal') && G && G.phase === 'play') closeModal(); };
addEventListener('resize', () => { if (Math.abs(autoUI() - (UI.auto || 1)) > .02) setScale(UI.scaleI ?? 1); else fitCards(); UI.handKey = null; if (G) render(); });

function boot(d) {
  document.documentElement.dataset.theme = 'dark';
  if (d && d.v === 5 && d.G) { G = d.G; RS = d.RS; UI.lock(); render(); if (G.phase === 'shop') UI.showShop(); else if (G.phase === 'results') UI.showResults(); else if (G.phase === 'over') startScreen(); }
  else { startScreen(); const q = new URLSearchParams(location.search); if (q.get('go')) { q.delete('go'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (_) {} $('gFade').classList.add('on', 'top'); setTimeout(enterDistrict, 300); } }   // Play on another district reloaded with ?go=1: straight in
}
(async () => {
  try {
    const r = await fetch(CITY.game(new URLSearchParams(location.search).get('district') || CITY.defaultDistrict)); loadData(await r.json());  // one data file per district
    const CM = window.CityMap; if (CM?.whenReady && CM?.roads) CM.whenReady().then(() => { let q = null; try { q = localStorage.getItem('dt_quality'); } catch (_) {} try { setQuality(q || 'auto'); CM.setZoomLimits?.(null, Math.round(500 * (UI.auto || 1))); /* zoom stays within the pre-drawn tiles */ } catch (_) {} buildRoads({roads: CM.roads(), districts: []}); }).catch(e => console.warn('roads', e));
    else fetch(CITY.mapData).then(x => x.json()).then(buildRoads).catch(e => console.warn('roads', e));
    for (let n = 0; n < 200 && !window.__map; n++) await new Promise(r => setTimeout(r, 100));
    try { window.claude?.hot?.snapshot(() => G ? {v: 5, G, RS} : {}); } catch (e) {}
    const go = d => { boot(d); };
    try { window.claude?.hot?.ready ? window.claude.hot.ready(go) : go(window.claude?.hot?.data ?? {}); } catch (e) { go({}); }
  } catch (e) { console.error(e); toast('The game data could not be loaded. Reload to try again.'); }
})();
})();

