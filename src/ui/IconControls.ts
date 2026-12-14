import { createUiIcon, type UiIconId } from './TacticalIcons';

export function describe(el: HTMLElement, label: string): void {
  el.setAttribute('aria-label', label);
  el.dataset.hint = label;
}

export function iconOnly(el: HTMLElement, icon: UiIconId, label: string): void {
  describe(el, label);
  el.replaceChildren(createUiIcon(icon));
}

// The overlay stays outside clipped buttons, canvas transforms and the draggable garage.
export function installIconHints(): void {
  const hint = document.createElement('div');
  hint.className = 'icon-hint';
  hint.setAttribute('aria-hidden', 'true');
  document.body.append(hint);
  let active: HTMLElement | null = null;
  function hide() {
    hint.hidden = true;
    active = null;
  }
  function show(e: Event) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-hint]') : null;
    if (!target || !target.dataset.hint || target.closest('.hidden')) return hide();
    if (active === target && hint.textContent === target.dataset.hint) return;
    active = target;
    hint.textContent = target.dataset.hint;
    hint.hidden = false;
    const rect = target.getBoundingClientRect();
    const left = rect.left + (rect.width - hint.offsetWidth) / 2;
    const top = rect.bottom + hint.offsetHeight + 16 > innerHeight ? rect.top - hint.offsetHeight - 10 : rect.bottom + 10;
    hint.style.left = Math.max(8, Math.min(innerWidth - hint.offsetWidth - 8, left)) + 'px';
    hint.style.top = Math.max(8, top) + 'px';
  }
  hide();
  document.addEventListener('pointerover', (ev) => {
    if (ev.pointerType !== 'touch' && ev.buttons === 0) show(ev);
  });
  document.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', show);
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', hide);
  document.addEventListener('click', hide);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
}

export function localizeIcons(vi: boolean): void {
  const icons: [string, UiIconId, string, string][] = [
    ['#pauseResumeBtn [data-lang]', 'play', 'Tiếp tục · Esc', 'Resume · Esc'],
    ['#pauseRestartBtn [data-lang]', 'restart', 'Chơi lại · R', 'Restart · R'],
    ['#pauseMenuBtn [data-lang]', 'home', 'Menu chính · M', 'Main menu · M'],
    ['#playAgainBtn [data-lang]', 'restart', 'Chơi lại', 'Play again'],
    ['#gameOverForgeBtn [data-lang]', 'wrench', 'Xưởng nâng cấp', 'Meta forge'],
    ['#gameOverMenuBtn [data-lang]', 'home', 'Menu chính', 'Main menu'],
    ['.go-score-kicker', 'star', 'Điểm', 'Score'],
    ['.go-mini-stat [data-lang="wave"]', 'tide', 'Đợt', 'Wave'],
    ['.go-mini-stat [data-lang="roomsCleared"]', 'route', 'Số phòng đã qua', 'Rooms cleared'],
    ['.go-mini-stat [data-lang="bossesSlain"]', 'crown', 'Boss đã hạ', 'Bosses defeated'],
    ['.go-mini-stat [data-lang="shardsEarned"]', 'diamond', 'Mảnh tàu', 'Shards'],
    ['#quickDraftRerollBtn [data-lang]', 'restart', 'Đổi lại · R', 'Reroll · R'],
    ['#mobileShootBtn', 'target', 'Bắn', 'Fire'],
    ['#mobileSkillBtn', 'diamond', 'Kỹ năng', 'Skill'],
    ['#mobileDashBtn', 'dash', 'Lướt', 'Dash'],
    ['#mobileVentBtn', 'snow', 'Tản nhiệt', 'Vent'],
    ['.ow-obj-wave .ow-obj-label', 'tide', 'Đợt', 'Wave'],
    ['.ow-obj-room .ow-obj-label', 'route', 'Phòng', 'Room'],
    ['.ow-obj-score .ow-obj-label', 'star', 'Điểm', 'Score'],
    ['.ow-obj-credits .ow-obj-label', 'coin', 'Xu', 'Credits'],
    ['.ow-heat-tag', 'heat', 'Nhiệt · R', 'Heat · R'],
    ['.ow-chrono-tag', 'time', 'Thời gian · F', 'Chrono · F'],
    ['.ow-en-tag', 'bolt', 'Năng lượng', 'Energy'],
    ['.ow-tile-icon', 'dash', 'Lướt · Shift', 'Dash · Shift'],
    ['#shieldBadge .ow-tile-key', 'shield', 'Khiên', 'Shield'],
    ['.shard-pill-label', 'diamond', 'Mảnh tàu', 'Shards'],
    ['.shop-wallet .wallet-label', 'coin', 'Xu', 'Credits'],
    ['#navViewDraft .ow-step-num', 'spark', 'Nâng cấp', 'Draft'],
    ['#navViewStore .ow-step-num', 'coin', 'Cửa hàng', 'Store'],
    ['#navViewGarage .ow-step-num', 'wrench', 'Xưởng', 'Garage'],
    ['#shopSkipBtn [data-lang]', 'play', 'Xuất kích', 'Launch'],
    ['#garageArmoryPanel .ow-panel-title', 'storage', 'Kho đồ', 'Inventory'],
    ['#openMetaForgeBtn [data-lang]', 'wrench', 'Xưởng nâng cấp', 'Meta forge'],
  ];
  describe(document.getElementById('rotateHull')!, vi ? 'Xoay thân tàu' : 'Rotate hull');
  for (const [selector, icon, vn, en] of icons) {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) continue;
    const label = vi ? vn : en;
    iconOnly(el, icon, label);
    const button = el.closest('button');
    if (button) describe(button, label);
  }

  for (const el of document.querySelectorAll<HTMLButtonElement>('.hangar-icon-btn, #playBtn, #tutorialBootBtn')) {
    const label = el.querySelector('[data-lang]')?.textContent;
    if (label) describe(el, label);
    el.removeAttribute('title');
  }
  const learn = document.querySelector('#tutorialBootBtn svg');
  learn?.replaceWith(createUiIcon('learn'));
  describe(document.getElementById('hudPauseBtn')!, vi ? 'Tạm dừng · Esc' : 'Pause · Esc');
}
