import { describe, expect, it } from 'vitest';
import { EventBus } from '../engine/EventBus';
import { createInitialGameState } from '../game/GameState';
import type { BossArchetype } from '../game/types';
import { createBoss, hitBoss, updateBossSystem } from '../game/systems/BossSystem';
import { createEnemy, updateEnemySystem } from '../game/systems/EnemySystem';
import { updateCombatSystem } from '../game/systems/CombatSystem';
import { spawnTacticalSquad } from '../game/systems/RoomSystem';

function arena(kind: BossArchetype) {
  const s = createInitialGameState();
  const bus = new EventBus();
  s.phase='PLAYING';
  s.wave=5;
  const b=s.boss=createBoss(s,kind,['AEGIS_PYLONS']);
  b.entering=false;
  b.x=s.player.x;
  b.y=s.player.y-210;
  b.attackCooldownMs=0;
  s.player.health=s.player.maxHealth=100000;
  function advance(frames: number) {
    for(let i=0;i<frames;i++){
      s.simTimeMs+=1000/60;
      updateEnemySystem(s,1000/60);
      updateBossSystem(s,bus,1000/60,()=>{});
      updateCombatSystem(s,bus,1000/60,()=>{});
    }
  }
  return {s,b,bus,advance};
}

describe('Boss encounters',()=>{
  it.each([0,1,2,3,4,5] as const)('interrupts the windup, then warns before the last form strikes (%i)',kind=>{
    const {b,s,advance}=arena(kind);
    advance(1);
    expect(b.cast).toBeTruthy();
    expect(s.scheduledBullets).toHaveLength(0);
    b.hp=b.maxHp*.59;
    advance(1);
    expect(b.cast).toBeNull();
    expect(b.transitioning).toBe(true);
    advance(104);
    expect(b.cast).toBeTruthy();
    b.hp=b.maxHp*.25;
    advance(1);
    expect(b.cast).toBeNull();
    for(let i=0;i<205 && !b.hazardZones.length;i++) advance(1);
    expect(b.hazardZones.length).toBeGreaterThanOrEqual(5);
    expect(b.hazardZones.every(z=>!z.detonated && z.warningMs>=600)).toBe(true);
    const target=b.hazardZones[0];
    s.player.x+=250;
    const fixed=target.x;
    advance(30);
    expect(target.x).toBe(fixed);
    expect(target.detonated).toBe(false);
    advance(47);
    expect(target.detonated).toBe(true);
    for(let i=0;i<1800 && b.state!=='RESTING';i++) advance(1);
    expect(b.state).toBe('RESTING');
  });

  it('only shields a living summoner while linked and removes only its own escorts',()=>{
    const {s,b,advance,bus}=arena(1);
    advance(43);
    const guard=s.enemies.find(e=>e.escort?.role==='guard')!;
    expect(guard.escort?.linked).toBe(true);
    const initial=b.hp;
    const hit=(d:number)=>hitBoss(s,b,d,false,b.x,b.y,bus);
    hit(100);
    expect(b.hp).toBe(initial-80);
    guard.ionizedMs=600;
    advance(1);
    hit(100);
    expect(b.hp).toBe(initial-180);
    const other=createEnemy(s,'medium');
    s.enemies.push(other);
    hit(999999);
    expect(s.enemies).toEqual([other]);
  });

  it.each([16, 66])('keeps a committed lane when another ship crowds it at distance %i',distance=>{
    const {s}=arena(1);
    s.boss=null;
    const pos={x:s.player.x+196,y:s.player.y};
    const striker=createEnemy(s,'small',true,pos,1);
    const neighbor=createEnemy(s,'medium',false,{x:pos.x,y:pos.y+distance});
    striker.aiState='windup';
    striker.telegraphTimerMs=striker.telegraphMaxMs=750;
    striker.telegraphAngle=Math.PI;
    striker.dashDirX=-1;
    striker.dashDirY=0;
    s.enemies.push(neighbor,striker);
    updateEnemySystem(s);
    expect(striker.x).toBe(pos.x);
    expect(striker.y).toBe(pos.y);
    striker.aiState='dash';
    striker.dashTimer=650;
    updateEnemySystem(s);
    expect(striker.x).toBeLessThan(pos.x);
    expect(striker.y).toBe(pos.y);
  });

  it('staggered escort attacks respect time dilation and commit to a dodgeable lane',()=>{
    const {s}=arena(1);
    s.boss=null;
    s.runRoomNumber=2;
    spawnTacticalSquad(s,[{type:'medium',special:'none'},{type:'small',special:'none'},{type:'small',special:'none'}]);
    const [,first,second]=s.enemies;
    for(const [i,e] of [first,second].entries()){
      e.ingressActive=false;
      e.x=s.player.x+(i===0?210:-210);
      e.y=s.player.y;
      e.lastShotMs=-100;
      e.escort!.cooldown=0;
    }
    updateEnemySystem(s);
    expect(first.aiState).toBe('windup');
    expect(second.aiState).toBe('chase');
    s.player.y+=120;
    s.timeScale=.5;
    for(let i=0;i<60;i++) updateEnemySystem(s);
    expect(first.aiState).toBe('windup');
    for(let i=0;i<35;i++) updateEnemySystem(s);
    expect(first.aiState).toBe('dash');
    expect(first.dashDirY).toBeCloseTo(0);
    expect(second.aiState).toBe('windup');
  });
});
