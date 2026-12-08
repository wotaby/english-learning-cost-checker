/* BL-047 英語学習コスト＆トラップ防衛チェッカー — vanilla JS, no external deps */
'use strict';
var STORAGE_KEY = 'bl047_english_cost_v1';

var Core = (function () {
  function num(v) { var n = Number(v); return isFinite(n) && n > 0 ? n : 0; }

  // 元利均等（月利=年率/12）の分割手数料。principal = 頭金控除後の残額
  function installmentInterest(principal, apr, n) {
    principal = num(principal); apr = num(apr); n = Math.floor(num(n));
    if (principal <= 0 || n <= 1 || apr <= 0) return 0;
    var r = apr / 100 / 12;
    var pay = principal * r / (1 - Math.pow(1 + r, -n));
    return Math.round(pay * n - principal);
  }

  function calcCoaching(o) {
    var total = num(o.total), down = Math.min(num(o.down), total);
    var n = Math.max(1, Math.floor(num(o.n)) || 1);
    var interest = n > 1 ? installmentInterest(total - down, o.apr, n) : 0;
    var grant = o.grant ? Math.min(Math.round(total * 0.2), 100000) : 0;
    return { total: total, interest: interest, grant: grant,
             gross: total + interest, net: total + interest - grant };
  }

  function perHour(net, hours) { return hours > 0 ? Math.round(net / hours) : null; }

  function calcRoutes(inp) {
    var months = Math.min(12, Math.max(1, Math.floor(num(inp.months)) || 1));
    var mh = num(inp.monthlyHours);
    var A = calcCoaching({ total: inp.A.total, down: inp.A.down, n: inp.A.n, apr: inp.A.apr, grant: inp.grant });
    var aHours = mh * months;
    var bHours = num(inp.B.lessonsPerMonth) * num(inp.B.lessonMin) / 60 * months;
    var bNet = num(inp.B.fee) * months;
    var cHours = num(inp.C.minPerDay) * 30 / 60 * months;
    var cNet = num(inp.C.fee) * months;
    var dNet = num(inp.D.books) + num(inp.D.exams) * num(inp.D.examFee);
    var dHours = mh * months;
    var routes = [
      { id: 'A', name: '英語コーチング', net: A.net, hours: aHours, detail: A },
      { id: 'B', name: 'オンライン英会話', net: bNet, hours: bHours },
      { id: 'C', name: '学習アプリ', net: cNet, hours: cHours },
      { id: 'D', name: '独学＋TOEIC受験', net: dNet, hours: dHours }
    ];
    routes.forEach(function (r) {
      r.perHour = perHour(r.net, r.hours);
      r.zeroHours = r.hours <= 0;
      r.message = r.zeroHours ? '学習時間0：実質単価算出不可（全額固定費損失）' : '';
    });
    var best = null;
    routes.forEach(function (r) { if (r.perHour !== null && (best === null || r.perHour < best.perHour)) best = r; });
    return { months: months, routes: routes, cheapest: best ? best.id : null };
  }

  // 幽霊受講: 毎日プラン vs 回数制プラン
  function ghostBreakeven(o) {
    var fee = num(o.dailyFee), planFee = num(o.planFee), planCount = num(o.planCount), lessons = num(o.lessons);
    if (planCount <= 0 || planFee <= 0) return null;
    var perLesson = planFee / planCount;
    var be = fee / perLesson;
    var cheaperCount = lessons < be && lessons <= planCount;
    return { perLesson: Math.round(perLesson), breakEven: be, breakEvenFloor: Math.floor(be),
             countPlanCheaper: cheaperCount,
             annualSaving: cheaperCount ? Math.round((fee - planFee) * 12) : 0 };
  }

  // 特商法 中途解約上限（語学教室: 開始前15,000円 / 開始後 既受講分＋min(50,000円, 残額の20%)）
  function cancelLimit(o) {
    var total = num(o.total), months = num(o.months), ratio = Math.min(1, num(o.consumedRatio) / 100);
    var started = !!o.started, days = o.daysSinceContract === '' || o.daysSinceContract == null ? null : num(o.daysSinceContract);
    var applicable = months > 2 && total > 50000;
    var consumed = started ? Math.round(total * ratio) : 0;
    var remaining = total - consumed;
    var cap = started ? Math.min(50000, Math.round(remaining * 0.2)) : Math.min(15000, total);
    var refund = Math.max(0, remaining - cap);
    return { applicable: applicable, coolingOff: applicable && days !== null && days <= 8,
             consumed: consumed, remaining: remaining, cap: cap, refund: refund };
  }

  function checklist(opts) {
    var L = ['【無料体験・自動更新トラップ防衛チェックリスト】',
      '□ 無料体験の終了日時（日付＋時刻）をカレンダーに登録した',
      '□ 解約/休会の締切は「更新日の前日」か「体験終了時刻まで」かを公式ページで確認した',
      '□ 年間割引などのオプションに加入している場合、先にオプションを解約しないと退会できないか確認した',
      '□ 「初月割引特典」が2ヶ月目の決済・自動更新を条件にしていないか確認した',
      '□ 分割払いの実質年率と総支払額（手数料込）を契約前に書面で確認した',
      '□ 返金保証の対象に入会金が含まれるか確認した',
      '□ 解約後も最終確認画面/完了メールをスクショ保存した',
      '□ 契約書面受領から8日以内ならクーリング・オフ（特商法・2ヶ月超かつ5万円超）',
      '□ 困ったら消費者ホットライン 188（いやや！）へ相談'];
    if (opts && opts.installment) L.push('※分割払い選択中：金利上乗せ額を確認すること');
    L.push('※金額・条件は参考目安（2026年12月時点）。必ず公式情報を確認してください。');
    return L.join('\n');
  }

  var PRESETS = {
    '': { label: '手入力' },
    progrit3: { label: 'PROGRIT 3ヶ月（参考目安）', total: 632500, n: 36, apr: 8.5, down: 15000, grant: true },
    dmm_daily: { label: 'DMM英会話 毎日1回（参考目安）', fee: 6980, lessonMin: 25 },
    nc: { label: 'ネイティブキャンプ 無制限（参考目安）', fee: 7480, lessonMin: 25 },
    study: { label: 'スタディサプリ TOEIC対策（参考目安）', fee: 3278 }
  };

  return { num: num, installmentInterest: installmentInterest, calcCoaching: calcCoaching, calcRoutes: calcRoutes,
           ghostBreakeven: ghostBreakeven, cancelLimit: cancelLimit, checklist: checklist, PRESETS: PRESETS };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Core; }

if (typeof document !== 'undefined') {
  (function () {
    var $ = function (id) { return document.getElementById(id); };
    var yen = function (n) { return n === null || n === undefined ? '算出不可' : Math.round(n).toLocaleString('ja-JP') + '円'; };
    var FIELDS = ['months', 'monthlyHours', 'aTotal', 'aDown', 'aN', 'aApr', 'grant', 'bFee', 'bLessons', 'bMin', 'bPlanFee', 'bPlanCount', 'bDaily',
      'cFee', 'cMin', 'dBooks', 'dExams', 'dExamFee', 'xTotal', 'xMonths', 'xRatio', 'xStarted', 'xDays', 'trial'];

    function read() {
      var o = {};
      FIELDS.forEach(function (f) { var e = $(f); o[f] = e.type === 'checkbox' ? e.checked : e.value; });
      return o;
    }
    function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(read())); } catch (e) { /* ignore */ } }
    function load() {
      try {
        var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (s) FIELDS.forEach(function (f) { if (f in s) { var e = $(f); if (e.type === 'checkbox') e.checked = !!s[f]; else e.value = s[f]; } });
      } catch (e) { /* ignore */ }
    }
    function render() {
      var v = read();
      var res = Core.calcRoutes({
        months: v.months, monthlyHours: v.monthlyHours, grant: v.grant,
        A: { total: v.aTotal, down: v.aDown, n: v.aN, apr: v.aApr },
        B: { fee: v.bFee, lessonsPerMonth: v.bLessons, lessonMin: v.bMin },
        C: { fee: v.cFee, minPerDay: v.cMin },
        D: { books: v.dBooks, exams: v.dExams, examFee: v.dExamFee }
      });
      var h = '<table><tr><th>ルート</th><th>実質負担総額</th><th>学習時間</th><th>実質1時間単価</th></tr>';
      res.routes.forEach(function (r) {
        h += '<tr class="' + (r.id === res.cheapest ? 'best' : '') + '"><td>' + r.name + (r.id === res.cheapest ? ' ★最安' : '') + '</td><td>' + yen(r.net) +
          '</td><td>' + (Math.round(r.hours * 10) / 10) + 'h</td><td>' + (r.zeroHours ? r.message : yen(r.perHour)) + '</td></tr>';
      });
      h += '</table>';
      var A = res.routes[0].detail;
      if (A.interest > 0) h += '<p class="warn">⚠ 分割手数料 +' + yen(A.interest) + '（一括比。支払総額 ' + yen(A.gross) + '）</p>';
      if (A.grant > 0) h += '<p class="ok">一般教育訓練給付金（20%・上限10万円）: −' + yen(A.grant) + '（修了認定・雇用保険要件あり）</p>';
      $('result').innerHTML = h;
      var g = Core.ghostBreakeven({ dailyFee: v.bDaily, planFee: v.bPlanFee, planCount: v.bPlanCount, lessons: v.bLessons });
      $('ghost').innerHTML = g && g.countPlanCheaper
        ? '<p class="warn">⚠ 幽霊受講: 月' + g.breakEvenFloor + '回以下なら回数制プランが安い。切替で年' + yen(g.annualSaving) + '削減見込み。</p>'
        : '<p>幽霊受講の損益分岐: 月約' + (g ? g.breakEvenFloor : '-') + '回未満なら回数制が有利（現在の入力では毎日プランで問題なし）。</p>';
      var c = Core.cancelLimit({ total: v.xTotal, months: v.xMonths, consumedRatio: v.xRatio, started: v.xStarted, daysSinceContract: v.xDays });
      $('cancel').innerHTML = c.applicable
        ? (c.coolingOff ? '<p class="ok">契約書面受領から8日以内：クーリング・オフ可能</p>' : '') +
          '<p>解約料上限 ' + yen(c.cap) + ' ／ 返金目安 ' + yen(c.refund) + '（既受講分 ' + yen(c.consumed) + '、残額 ' + yen(c.remaining) + '）</p>'
        : '<p>特定継続的役務提供（2ヶ月超かつ5万円超）に該当しない可能性があります。</p>';
      $('checklist').textContent = Core.checklist({ installment: A.interest > 0 });
      save();
    }
    document.addEventListener('DOMContentLoaded', function () {
      load();
      document.querySelectorAll('input,select').forEach(function (e) { e.addEventListener('input', render); e.addEventListener('change', render); });
      $('preset').addEventListener('change', function () {
        var p = Core.PRESETS[this.value];
        if (p && p.total) { $('aTotal').value = p.total; $('aN').value = p.n; $('aApr').value = p.apr; $('aDown').value = p.down; $('grant').checked = !!p.grant; }
        render();
      });
      $('copy').addEventListener('click', function () {
        var t = $('checklist').textContent;
        if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { $('copy').textContent = 'コピーしました'; });
      });
      $('reset').addEventListener('click', function () { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } location.reload(); });
      render();
    });
  })();
}
