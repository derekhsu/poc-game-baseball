// client/src/scene/Character.jsx
import { useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useFBX } from '@react-three/drei';
import { useAnimations } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PITCH_CLIP_RELEASE, SWING_CLIP_START, SWING_FADE_SEC, getFrameTime, getSecondsSinceRelease } from './pitchTiming';
import { TEAMS, disposePlayer, dressPlayer } from './playerModel';
import { equipPlayer } from './playerGear';

const CLIP_FPS = 30;
const PITCHER_READY_FRAMES = 6; // 投球動畫開頭站著不動的格數
const HIT_FRAMES = 60; // 打擊動畫只取到收棒站穩（第 2 秒），後段會跑離原位，回待機時像滑回來
const FADE_SEC = 0.3; // 一般動作之間的淡入淡出

/**
 * 角色元件 - 使用 useFBX 載入 Mixamo 動畫
 * @param {string} role - 'pitcher' | 'batter'
 * @param {'host' | 'guest'} seat - 扮演這個角色的玩家席位，決定隊伍顏色與背號
 * @param {string} animationState - 'idle' | 'pitch' | 'hit' | 'strike'
 * @param {number} [pitchStartedAt] - 這一球的時鐘起點（incomingPitch.startedAt），只有投手需要
 * @param {Array} position - [x, y, z]
 * @param {number} rotation - Y 軸旋轉角度（弧度）
 */
export default function Character({ role, seat, animationState = 'idle', pitchStartedAt, position = [0, 0, 0], rotation = 0 }) {
  const groupRef = useRef();
  const activeAction = useRef(null); // 目前播放中（或正在淡入）的動畫
  const playedSeat = useRef(seat); // 上次切換動畫時的席位，用來認出換局

  // 載入對應的 FBX 動畫檔
  // useFBX 在 Suspense 裡自動處理非同步載入
  const idleFbx = useFBX('/models/idle.fbx');
  const pitchFbx = useFBX('/models/pitcher.fbx');
  const hitFbx = useFBX('/models/batter_hit.fbx');
  const strikeFbx = useFBX('/models/batter_strike.fbx');

  // 取出各 FBX 的 animation clips，並重新命名方便辨識
  const animations = useMemo(() => {
    const clips = [];
    if (role === 'pitcher' && pitchFbx.animations.length > 0) {
      // idle.fbx 是打者的握棒姿勢，投手待機改用投球動畫開頭的站姿
      clips.push(THREE.AnimationUtils.subclip(pitchFbx.animations[0], 'idle', 0, PITCHER_READY_FRAMES, CLIP_FPS));
    } else if (idleFbx.animations.length > 0) {
      const clip = idleFbx.animations[0].clone();
      clip.name = 'idle';
      clips.push(clip);
    }
    if (pitchFbx.animations.length > 0) {
      const clip = pitchFbx.animations[0].clone();
      clip.name = 'pitch';
      clips.push(clip);
    }
    if (hitFbx.animations.length > 0) {
      clips.push(THREE.AnimationUtils.subclip(hitFbx.animations[0], 'hit', 0, HIT_FRAMES, CLIP_FPS));
    }
    if (strikeFbx.animations.length > 0) {
      const clip = strikeFbx.animations[0].clone();
      clip.name = 'strike';
      clips.push(clip);
    }
    return clips;
  }, [role, idleFbx, pitchFbx, hitFbx, strikeFbx]);

  // 使用 idle FBX 的骨架作為主模型（所有動畫共用同一套骨骼）
  const player = useMemo(() => {
    // 必須用 SkeletonUtils.clone：Object3D.clone() 複製出來的 SkinnedMesh 仍綁在原始 FBX 的骨頭上，
    // 動畫、縮放與位置都不會作用到看得見的網格，且兩個角色會共用同一副骨架
    const clone = cloneSkinned(idleFbx);
    // Mixamo FBX 的單位是公分（模型約 181 高），縮成公尺
    clone.scale.setScalar(0.01);
    // 球衣與球具都是這個角色自己的 geometry / material，不會動到 FBX 原始資料
    const outfit = dressPlayer(clone, role);
    const gear = equipPlayer(outfit.skeleton, role);
    return {
      model: clone,
      heldBall: gear.heldBall,
      setTeam: (team) => {
        outfit.setTeam(team);
        gear.setTeam(team);
      },
    };
  }, [idleFbx, role]);

  useEffect(() => () => disposePlayer(player.model), [player]);

  // 換局時同一個角色換人扮演，只換顏色與背號，不重建模型（動畫綁在原本的骨頭上）
  useLayoutEffect(() => {
    player.setTeam(TEAMS[seat] ?? TEAMS.host);
  }, [player, seat]);

  const { actions, mixer } = useAnimations(animations, groupRef);

  // 待機時右手垂在腿邊，球會陷進大腿，所以投球動作開始才顯示手上的球
  useLayoutEffect(() => {
    if (player.heldBall) player.heldBall.visible = animationState === 'pitch';
  }, [player, animationState]);

  // 投球動畫與手上的球都由這一球的時鐘推算，與 Ball.jsx 同一格交接。
  // 優先序 -1：要在 useAnimations 更新骨架之前設定動畫時間，否則手會慢一格
  useFrame((state) => {
    if (animationState !== 'pitch') return;
    const t = getSecondsSinceRelease(pitchStartedAt, getFrameTime(state));
    if (player.heldBall) player.heldBall.visible = t < 0;
    const action = actions.pitch;
    if (action) action.time = Math.min(PITCH_CLIP_RELEASE + t, action.getClip().duration);
  }, -1);

  // 根據 animationState 切換動畫。
  // 必須用 useLayoutEffect：useEffect 可能晚一格才執行，那一格會先畫出舊動作
  useLayoutEffect(() => {
    if (!actions) return;

    // 換局時換人上場：直接從待機開始，不淡出上一位沒播完的揮棒（鏡頭同時切換，看不出跳動）
    const isNewPlayer = playedSeat.current !== seat;
    if (isNewPlayer) {
      playedSeat.current = seat;
      mixer.stopAllAction();
      activeAction.current = null;
    }

    const play = (name, startAt = 0, fade = FADE_SEC) => {
      const target = actions[name];
      // 已經在播就不重來：揮棒播完會先自己回到待機，之後 animationState 才變成 idle
      if (!target || (target === activeAction.current && target.isRunning())) return;

      // 其他動畫要用同樣的時間淡出：姿勢是依權重平均的，只縮短淡入仍會混到舊動作
      if (fade > 0) {
        Object.values(actions).forEach((a) => {
          if (a !== target) a.setEffectiveTimeScale(1).fadeOut(fade);
        });
      }

      target
        .reset()
        // 投球動畫的時間每格由時鐘直接設定（見上方 useFrame），不讓 mixer 另外累加
        .setEffectiveTimeScale(name === 'pitch' ? 0 : 1)
        .setEffectiveWeight(1)
        .play();
      if (fade > 0) target.fadeIn(fade);
      target.time = startAt; // reset 會把時間歸零，所以放在最後
      if (name !== 'idle') {
        target.setLoop(THREE.LoopOnce, 1);
        target.clampWhenFinished = true;
      }
      activeAction.current = target;
    };

    const swingStart = SWING_CLIP_START[animationState];
    if (swingStart === undefined) {
      // 剛停掉所有動畫時不能淡入：權重不足的部分會混到模型的原始姿勢
      play(actions[animationState] ? animationState : 'idle', 0, isNewPlayer ? 0 : FADE_SEC);
      return;
    }

    // 揮棒從快掃過本壘的地方播起，播完回到待機
    play(animationState, swingStart, SWING_FADE_SEC);
    const onFinished = (event) => {
      if (event.action === actions[animationState]) play('idle');
    };
    mixer.addEventListener('finished', onFinished);
    return () => mixer.removeEventListener('finished', onFinished);
  }, [animationState, actions, mixer, seat]);

  return (
    <group ref={groupRef} position={position} rotation={[0, rotation, 0]}>
      <primitive object={player.model} />
    </group>
  );
}
