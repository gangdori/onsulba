// 3D 모듈을 기다리지 않고 서버와 동일한 배치로 좌석을 그린다.
import { SEAT_BY_ID } from '/shared/layout.js';
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var COLORS = { m: '#79aefc', f: '#ff94b4' };
  var selected = null; // 고른 성별
  var last = null;

  // 좌석 번호(0~7)의 그림 위치: 왼쪽면(벽→끝) 0-2, 끝면 3-4, 오른쪽면(끝→벽) 5-7
  function spot(order) {
    if (order < 3) return [4, 16 + order * 17];
    if (order < 5) return [order === 3 ? 22 : 42, 70];
    return [60, 16 + (7 - order) * 17];
  }

  function draw(status) {
    var svg = document.getElementById('seatMap');
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var make = function (tag, attrs) {
      var n = document.createElementNS(NS, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      svg.appendChild(n);
      return n;
    };
    make('rect', { x: 0, y: 0, width: 300, height: 5, rx: 2, fill: 'rgba(243,168,92,0.55)' }); // 백바
    for (var b = 0; b < 3; b++) {
      var ox = 18 + b * 100;
      make('path', { d: 'M' + (ox + 13) + ' 6 V58 H' + (ox + 51) + ' V6', fill: 'none', stroke: ['#f97779','#55cdb6','#aa93f6'][b], 'stroke-width': 7, 'stroke-linejoin': 'round' });
      make('text', { x: ox + 32, y: 35, fill:'#f8e6cf', 'text-anchor':'middle', 'font-size':11 }).textContent = ['노을','달빛','새벽'][b];
      for (var o = 0; o < 8; o++) {
        var p = spot(o);
        const seat = SEAT_BY_ID.get(b + '-' + o);
        const occupied = !!status.seats?.[seat.id];
        const color = COLORS[seat.gender];
        const dot = make('rect', {
          x: ox + p[0] - 5, y: p[1] - 5, width: 10, height: 10, rx: seat.gender === 'm' ? 2 : 5,
          fill: occupied ? color : 'none', stroke: color, 'stroke-width': 1.8,
        });
        const title = document.createElementNS(NS, 'title');
        title.textContent = `${o + 1}번 ${seat.gender === 'm' ? '남성석' : '여성석'} · ${occupied ? '착석' : '빈자리'}`;
        dot.appendChild(title);
      }
    }
  }

  function render(status) {
    last = status || last;
    if (!last) return;
    var s = last;
    var total = s.counts.m + s.counts.f;
    var cap = s.capacity || 24;
    var wait = s.waiting.m + s.waiting.f;
    var level = total >= cap ? ['full', '만석'] : total / cap >= 0.6 ? ['busy', '붐벼요'] : total / cap >= 0.25 ? ['mid', '적당해요'] : total > 0 ? ['calm', '여유로워요'] : ['calm', '아직 한산해요'];
    var el = document.getElementById('crowd');
    if (!el) return;
    el.dataset.level = level[0];
    document.getElementById('crowdLevel').textContent = level[1];
    var elsewhere = s.elsewhere && s.elsewhere.guests > 0 ? ' · 다른 층에 ' + s.elsewhere.guests + '명' : '';
    document.getElementById('crowdCount').textContent = '지금 ' + total + '명 · 빈자리 ' + (cap - total) + (wait ? ' · 대기 ' + wait + '명' : '') + elsewhere;
    draw(s);
    document.getElementById('seatMap').setAttribute('aria-label',
      `남성석 ${cap / 2 - s.counts.m}자리, 여성석 ${cap / 2 - s.counts.f}자리 비어 있음`);

    var note = document.getElementById('crowdNote');
    var label = { m: '남성', f: '여성' };
    if (!selected || !s.admit) {
      note.textContent = total === 0 ? '첫 손님이 되어 보세요. 성별을 고르면 바로 앉을 수 있는지 알려 드려요.' : '성별을 고르면 바로 앉을 수 있는지 알려 드려요.';
      note.className = '';
    } else {
      var a = s.admit[selected];
      var other = label[selected === 'm' ? 'f' : 'm'];
      note.className = a.ok ? 'ok' : 'wait';
      note.textContent = a.ok
        ? label[selected] + ' 손님은 지금 바로 앉을 수 있어요.'
        : a.reason === 'full'
          ? label[selected] + ' 자리가 모두 찼어요. 올라가서 줄을 서면 자리가 나는 대로 들어가요' + (a.ahead ? ' (앞에 ' + a.ahead + '명).' : '.')
          : a.reason === 'queue'
            ? label[selected] + ' 손님 ' + a.ahead + '명이 먼저 줄 서 있어요.'
            : '지금은 ' + label[selected] + ' 손님이 더 많아요. ' + other + ' 손님이 오면 들어갈 수 있어요' + (a.ahead ? ' (앞에 ' + a.ahead + '명).' : '.');
    }
  }

  window.onsulbaCrowd = {
    render: render,
    /** 서버가 보내는 전체 상태(users 포함)에서 좌석 지도를 만든다 */
    fromState: function (m) {
      var seats = {};
      for (var i = 0; i < m.users.length; i++) seats[m.users[i].seatId] = m.users[i].gender;
      render({ counts: m.counts, waiting: m.waiting, capacity: m.capacity, admit: m.admit, elsewhere: m.elsewhere, seats: seats });
    },
    setGender: function (g) {
      selected = g;
      render();
    },
    /** 이 성별이 지금 바로 앉을 수 있는지 (모르면 null) */
    admitFor: function (g) {
      return last && last.admit && g ? last.admit[g] : null;
    },
  };

  fetch('/api/status')
    .then(function (r) {
      return r.json();
    })
    .then(function (s) {
      if (!last) render(s);
    })
    .catch(function () {});
})();
