// 3D를 시작할 수 없을 때도 같은 서버의 좌석과 채팅, 주문을 이용한다.
import { SEATS, SEAT_BY_ID } from '/shared/layout.js';
import { ZONES } from './garden-settings.js';

export class SeatMapScene {
  users = [];
  view = 'foyer';

  constructor(container) {
    document.body.classList.add('seat-map-mode');
    this.map = document.createElement('div');
    this.map.id = 'simpleSeats';
    container.append(this.map);
    document.getElementById('peekBar').textContent = '좌석 둘러보기';
    this.enterStreet();
  }

  enterStreet() {
    this.view = 'street';
    this.map.textContent = '3D 대신 간편 좌석 화면으로 입장할 수 있어요.';
  }

  setUsers(users, queue, myId) {
    this.users = users;
    this.myId = myId;
    this.draw();
  }

  setView(view) {
    this.view = view;
    this.draw();
  }

  showRoof(view) {
    this.setView(view);
  }

  focusSeat(seatId) {
    this.setView(SEAT_BY_ID.get(seatId));
    this.onSelfSeated?.();
  }

  setFocusUser(id) {
    this.focus = id;
    this.draw();
  }

  setMoveMode(gender) {
    this.move = gender;
    this.draw();
  }

  draw() {
    if (this.view === 'street') return;
    if (this.view === 'foyer') {
      this.map.textContent = '17층 · 루프탑 로비';
      return;
    }
    const seated = document.body.dataset.phase === 'seated';
    const bySeat = new Map(this.users.map(user => [user.seatId, user]));
    this.map.replaceChildren();
    ZONES.forEach((zone, bar) => {
      if (this.view !== 'overview' && bar !== this.view.bar) return;
      const row = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = zone + ' 바';
      row.append(title);
      for (const seat of SEATS) {
        if (seat.bar !== bar) continue;
        const user = bySeat.get(seat.id);
        const button = document.createElement('button');
        const canMove = !user && seat.gender === this.move;
        button.disabled = !seated || (!user && !canMove);
        button.dataset.gender = seat.gender;
        button.classList.toggle('selected', !!user && (user.id === this.myId || user.id === this.focus));
        button.textContent = user ? (seated ? user.name : '착석') : canMove ? '＋ 이동' : '빈자리';
        const label = seat.gender === 'm' ? '남성석' : '여성석';
        button.setAttribute('aria-label', `${zone} ${seat.order + 1}번 ${label} ${button.textContent}`);
        button.onclick = () => user ? this.onPickUser(user.id) : this.onPickSeat(seat.id);
        row.append(button);
      }
      this.map.append(row);
    });
  }

  // 연출 대신 즉시 도착 처리한다. 서버의 주문·착석 확인은 그대로 사용한다.
  rideElevator(onFloor) { onFloor(17); }
  summonStaff(id) { if (id === this.myId) this.onStaffArrived?.(); }
  openStreetDoor() {}
  skipRide() {}
  stepOut() {}
  setSelfPreview() {}
  setPanel() {}
  setSpeaking() {}
  dismissStaff() {}
  say() {}
  cheers() {}
}
