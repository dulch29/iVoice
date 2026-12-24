import type { StoryBlueprint, WorldState } from './types';

/**
 * Pilot cast-based story (Task 4.1, docs/IVOICE_DEV_PLAN.md).
 *
 * Four playable characters split across one city map, meet NPCs, trip traps
 * and can clash over the signal box. Playable solo (1 human + 3 bots), partial
 * or full co-op. Audio-first: no scene artwork.
 *
 * Not registered in registry.ts yet: it needs the split-party room store and
 * zone director (Tasks 2.1, 3.1) before it plays as designed.
 */

export const SIGNAL_LOCKDOWN_GOAL_NODE = 'tower';

export const INITIAL_SIGNAL_LOCKDOWN_WORLD_STATE: WorldState = {
  location: 'market',
  locationLabel: 'ตลาดเช้าร้าง',
  tapeState: 'stopped',
  doorState: 'locked',
  lightsOn: false,
  mintStatus: 'พลอยถือแผนที่เมืองอยู่ที่ท่าเรือข้ามฟาก',
  knightStatus: 'ไก่หายเข้าซอยหลังตลาดตั้งแต่ไฟดับ',
  inventory: ['ไฟฉาย'],
  activeThreads: [
    'เป้าหมาย: พากล่องสัญญาณขึ้นเสาสัญญาณบนดาดฟ้า ส่งสัญญาณขอความช่วยเหลือก่อน 05:00',
    'วิทยุกู้ภัยบอกว่ากล่องสัญญาณตกอยู่ที่โกดังไปรษณีย์',
  ],
  minutesLeft: 30,
  narrativeFrame: 'storyline',
  sceneMap: {
    currentNodeId: 'market',
    nodes: [
      { id: 'market', label: 'ตลาดเช้าร้าง', kind: 'outdoor', status: 'visited', gridX: 0, gridY: 0, description: 'แผงผักว่างเปล่า ไฟถนนดับทั้งซอย' },
      { id: 'alley', label: 'ซอยหลังตลาด', kind: 'outdoor', status: 'discovered', gridX: 1, gridY: 0, description: 'ซอยแคบ มีมอเตอร์ไซค์ส่งของจอดทิ้งไว้' },
      { id: 'pier', label: 'ท่าเรือข้ามฟาก', kind: 'outdoor', status: 'discovered', gridX: 0, gridY: 1, description: 'เรือข้ามฟากจอดนิ่ง มีแผงขายของชำของลุงเหน่ง' },
      { id: 'warehouse', label: 'โกดังไปรษณีย์', kind: 'danger', status: 'hinted', gridX: 2, gridY: 0, description: 'ประตูโกดังเปิดแง้ม มีลวดสลิงขึงไว้ต่ำๆ' },
      { id: 'clinic', label: 'คลินิกชุมชน', kind: 'room', status: 'hinted', gridX: 1, gridY: 1, description: 'ไฟสำรองยังติด พี่แนนพยาบาลยังเฝ้าอยู่' },
      { id: 'bridge', label: 'สะพานลอย', kind: 'outdoor', status: 'hinted', gridX: 2, gridY: 1, description: 'บันไดฝั่งโกดังพังลงมาขวางทาง' },
      { id: 'tower', label: 'เสาสัญญาณบนดาดฟ้า', kind: 'landmark', status: 'hinted', gridX: 3, gridY: 1, description: 'เสาส่งสัญญาณที่ยังมีไฟสำรอง' },
    ],
    edges: [
      { from: 'market', to: 'alley' },
      { from: 'market', to: 'pier' },
      { from: 'alley', to: 'warehouse' },
      { from: 'pier', to: 'clinic' },
      { from: 'alley', to: 'clinic' },
      { from: 'clinic', to: 'bridge' },
      { from: 'warehouse', to: 'bridge', blocked: true },
      { from: 'bridge', to: 'tower' },
    ],
    items: [
      { id: 'item_signal_box', name: 'กล่องสัญญาณ', nodeId: 'warehouse', status: 'spotted', hint: 'กล่องเหล็กสีส้ม มีเสาอากาศพับได้' },
      { id: 'item_crowbar', name: 'ชะแลง', nodeId: 'alley', status: 'spotted', hint: 'ใช้งัดบันไดสะพานที่พังขวางทาง' },
      { id: 'item_rope', name: 'เชือกไนลอน', nodeId: 'pier', status: 'spotted', hint: 'ขึงดักทางได้' },
    ],
    traps: [
      { id: 'trap_warehouse_wire', nodeId: 'warehouse', ownerCastId: 'world', kind: 'snare', armed: true, counterItem: 'คีมตัดลวด' },
    ],
    playerPositions: {
      cast_tum: 'market',
      cast_nam: 'market',
      cast_ploy: 'pier',
      cast_kai: 'alley',
    },
    threatNodeId: 'warehouse',
  },
};

export const SIGNAL_LOCKDOWN_BLUEPRINT: StoryBlueprint = {
  id: 'signal-lockdown',
  title: 'ชิงกล่องสัญญาณ เมืองปิดตาย',
  subtitle: 'ไฟดับทั้งเมือง · 4 คน 4 เส้นทาง · ใครจะได้ส่งสัญญาณ',
  theme: 'action-shonen',
  ambience: 'room',
  goal: 'พากล่องสัญญาณจากโกดังไปรษณีย์ขึ้นเสาสัญญาณบนดาดฟ้า แล้วส่งสัญญาณขอความช่วยเหลือก่อน 05:00',
  deadline: '30 นาที (04:30 → 05:00) ก่อนแบตเตอรี่สำรองของเสาสัญญาณจะหมด',
  containment: 'ไฟดับทั้งเมือง โทรศัพท์ไม่มีสัญญาณ ทางออกเมืองถูกปิด เหลือแค่เสาสัญญาณบนดาดฟ้าที่ยังมีไฟสำรอง',
  specialRules: [
    'ทุกคนเดินคนละเส้นทางได้ เปลี่ยนใจย้อนกลับได้ และมาเจอกันกลางทาง',
    'ประตูโกดังมีลวดสลิงดักไว้ ต้องใช้คีมตัดลวดถึงจะผ่านได้โดยไม่ติด',
    'บันไดสะพานลอยฝั่งโกดังพัง ต้องงัดด้วยชะแลงก่อน ไม่งั้นต้องอ้อมผ่านคลินิก',
    'ใครพยายามแย่งกล่องสัญญาณกันในโซนเดียวกัน จะเข้าสู่การปะทะ 15 วินาที',
  ],
  keyClues: [
    'วิทยุกู้ภัยบอกว่ากล่องสัญญาณตกอยู่ที่โกดังไปรษณีย์',
    'ลุงเหน่งที่ท่าเรือมีคีมตัดลวดกับแบตเตอรี่สำรอง แต่ต้องมีของแลก',
    'พี่แนนที่คลินิกรู้ว่ามีลวดดักประตูโกดัง และบันไดสะพานพัง',
  ],
  setting:
    '04:30 น. ไฟดับทั้งเมืองมาสามชั่วโมง ตลาดเช้าที่ควรคึกคักเงียบสนิท วิทยุกู้ภัยเครื่องเดียวที่ยังติดบอกว่าต้องส่งสัญญาณจากเสาบนดาดฟ้าให้ทันก่อนแบตหมด',
  premise:
    'ตั้ม น้ำ พลอย และไก่ เพื่อนบ้านสี่คนที่ติดอยู่ในเมืองปิดตาย ต้องพากล่องสัญญาณขึ้นเสาให้ทัน แต่แต่ละคนอยู่คนละมุมเมือง และไม่ใช่ทุกคนที่อยากให้ความช่วยเหลือมาถึง',
  openingSummary:
    '04:30 ไฟดับทั้งเมือง วิทยุกู้ภัยบอกว่ากล่องสัญญาณอยู่ที่โกดังไปรษณีย์ และต้องส่งสัญญาณจากเสาบนดาดฟ้าก่อน 05:00',
  truthSheet: `ความจริงของเรื่อง (Truth Sheet):
แผนที่ 7 โซน: ตลาดเช้าร้าง (market จุดเกิดตั้มกับน้ำ), ซอยหลังตลาด (alley จุดเกิดไก่ มีชะแลง), ท่าเรือข้ามฟาก (pier จุดเกิดพลอย มีเชือกไนลอน), โกดังไปรษณีย์ (warehouse มีกล่องสัญญาณ ประตูมีลวดสลิงดัก), คลินิกชุมชน (clinic), สะพานลอย (bridge บันไดฝั่งโกดังพัง), เสาสัญญาณบนดาดฟ้า (tower เป้าหมาย).
ตัวละครเล่นได้ 4 คน: ตั้ม (บู๊ ลุยก่อนคิด), พลอย (วางแผน เก็บของ), ไก่ (มีภารกิจลับ อยากเอากล่องไปขายให้คนนอกเมืองที่ท่าเรือ), น้ำ (สายช่วยเหลือ มีชุดปฐมพยาบาล). คนที่ไม่มีผู้เล่นคุม ระบบบอทจะเดินแทน.
NPC: ลุงเหน่ง (ท่าเรือ พ่อค้า แลกของได้เฉพาะคีมตัดลวดกับแบตเตอรี่สำรอง), พี่แนน (คลินิก บอกใบ้เรื่องลวดดักและบันไดพัง), ไรเดอร์ปลอม (ซอย ทำทีช่วย แต่ฉกของไป 1 ชิ้นแล้วหนี).
ผลทุกอย่างของการปะทะ กับดัก และ NPC มาจากระบบ ให้บรรยายตาม engine_verdict เท่านั้น ห้ามเสกของ ห้ามให้ใครตายหรือหายไปจากเรื่อง.
ฉากจบ: ส่งสัญญาณสำเร็จ (กล่องสัญญาณถึงเสาก่อนหมดเวลา), ไก่ขายกล่องสำเร็จ (ไก่ถือกล่องไปถึงท่าเรือ), เมืองมืดจนเช้า (หมดเวลา), แยกย้ายเอาตัวรอด (ทุกคนติดอยู่คนละที่).`,
  initialWorldState: INITIAL_SIGNAL_LOCKDOWN_WORLD_STATE,
  playableCast: [
    {
      id: 'cast_tum',
      name: 'ตั้ม',
      title: 'สายบู๊',
      personality: 'ใจร้อน ลุยก่อนคิด ปกป้องเพื่อนเสมอ',
      archetype: 'bold',
      startingNodeId: 'market',
      startingItems: ['ไฟฉาย'],
      skill: { id: 'tum_charge', title: 'พุ่งชนไม่ถอย', bonusHint: '+2 เมื่อบุก ผลัก หรือฝ่าทาง', keywords: ['บุก', 'ผลัก', 'พุ่ง', 'ฝ่า', 'ดัน'] },
      voiceSpeakerId: 'narrator',
    },
    {
      id: 'cast_ploy',
      name: 'พลอย',
      title: 'สายวางแผน',
      personality: 'ใจเย็น จำทางเก่ง ชอบเก็บของไว้ก่อนเผื่อใช้',
      archetype: 'planner',
      startingNodeId: 'pier',
      startingItems: ['แผนที่เมือง'],
      skill: { id: 'ploy_route', title: 'อ่านเส้นทาง', bonusHint: '+2 เมื่อตรวจ วางแผน หรือหาทางลัด', keywords: ['ตรวจ', 'วางแผน', 'แผนที่', 'ทางลัด', 'เช็ก'] },
      voiceSpeakerId: 'mint',
    },
    {
      id: 'cast_kai',
      name: 'ไก่',
      title: 'สายเหลี่ยม',
      personality: 'ยิ้มง่าย พูดเก่ง แต่มีแผนของตัวเองเสมอ',
      archetype: 'schemer',
      startingNodeId: 'alley',
      startingItems: ['เชือกฟาง'],
      skill: { id: 'kai_trick', title: 'มือไวลิ้นยาว', bonusHint: '+2 เมื่อหลอกล่อ แอบหยิบ หรือวางกับดัก', keywords: ['หลอก', 'แอบ', 'ดัก', 'ล่อ', 'ฉก'] },
      secretGoal: {
        id: 'kai_sell_box',
        title: 'ขายกล่องให้คนนอก',
        description: 'มีคนนอกเมืองรออยู่ที่ท่าเรือ ถ้าเอากล่องสัญญาณไปให้ได้ จะได้เงินก้อนใหญ่',
        winCondition: 'carry_item_at:กล่องสัญญาณ@pier',
        allowsPvp: true,
      },
      voiceSpeakerId: 'knight',
    },
    {
      id: 'cast_nam',
      name: 'น้ำ',
      title: 'สายช่วยเหลือ',
      personality: 'อ่อนโยน ห่วงเพื่อน ไม่ยอมทิ้งใครไว้ข้างหลัง',
      archetype: 'support',
      startingNodeId: 'market',
      startingItems: ['ชุดปฐมพยาบาล'],
      skill: { id: 'nam_aid', title: 'มือพยาบาล', bonusHint: '+2 เมื่อช่วย ปลอบ หรือรักษาเพื่อน', keywords: ['ช่วย', 'ปลอบ', 'รักษา', 'พยุง', 'ดึง'] },
      voiceSpeakerId: 'tape',
    },
  ],
  npcs: [
    { id: 'npc_uncle_neng', name: 'ลุงเหน่ง', nodeId: 'pier', archetype: 'trader', maxTurns: 2, stockItems: ['คีมตัดลวด', 'แบตเตอรี่สำรอง'] },
    {
      id: 'npc_nurse_nan',
      name: 'พี่แนน',
      nodeId: 'clinic',
      archetype: 'informant',
      maxTurns: 1,
      knownClues: ['ประตูโกดังมีลวดสลิงขึงไว้ ต้องใช้คีมตัดลวด ลุงเหน่งที่ท่าเรือมีขาย', 'บันไดสะพานฝั่งโกดังพัง ต้องงัดด้วยชะแลงที่ตกอยู่ในซอย'],
    },
    {
      id: 'npc_fake_rider',
      name: 'ไรเดอร์ปลอม',
      nodeId: 'alley',
      archetype: 'trickster',
      maxTurns: 1,
      trapEffect: 'steal_1_item',
      knownClues: ['เขาบอกว่ากล่องสัญญาณถูกย้ายไปคลินิกแล้ว ซึ่งไม่จริง'],
    },
  ],
  cast: {
    narrator: {
      id: 'narrator',
      name: 'ผู้บรรยาย',
      gender: 'male',
      role: 'ผู้บรรยายเหตุการณ์ในเมืองปิดตาย',
      voiceName: 'Charon',
      voiceDescription: 'นิ่ง กระชับ เร่งจังหวะตามสถานการณ์',
      register: 'narrator',
      dspProfile: 'room_human',
    },
    mint: {
      id: 'mint',
      name: 'พลอย',
      gender: 'female',
      role: 'เพื่อนบ้านสายวางแผน',
      voiceName: 'Aoede',
      voiceDescription: 'ใจเย็น ชัดถ้อยชัดคำ',
      register: 'peer',
      dspProfile: 'room_human',
    },
    knight: {
      id: 'knight',
      name: 'ไก่',
      gender: 'male',
      role: 'เพื่อนบ้านสายเหลี่ยม',
      voiceName: 'Puck',
      voiceDescription: 'ร่าเริง พูดเร็ว มีลับลมคมใน',
      register: 'peer',
      dspProfile: 'room_human',
    },
    tape: {
      id: 'tape',
      name: 'วิทยุกู้ภัย',
      gender: 'female',
      role: 'เสียงวิทยุสื่อสารกู้ภัยเครื่องเดียวที่ยังติดต่อได้',
      voiceName: 'Kore',
      voiceDescription: 'สัญญาณขาดๆ หายๆ เร่งรีบ',
      register: 'formal_guard',
      dspProfile: 'car_radio',
    },
  },
  beats: [
    { beat: 1, clockTime: '04:30', title: 'ไฟดับทั้งเมือง', goal: 'รู้ว่ากล่องสัญญาณอยู่โกดังไปรษณีย์ และเลือกว่าจะไปทางไหน' },
    { beat: 2, clockTime: '04:36', title: 'คนละเส้นทาง', goal: 'แต่ละคนเจอ NPC และของจำเป็นระหว่างทาง (คีม ชะแลง เชือก)' },
    { beat: 3, clockTime: '04:44', title: 'ลวดดักหน้าโกดัง', goal: 'ฝ่าลวดสลิงเข้าโกดังเอากล่องสัญญาณ' },
    { beat: 4, clockTime: '04:52', title: 'ใครถือกล่อง', goal: 'รวมตัวกันที่สะพาน และตัดสินว่าใครจะได้ถือกล่องไปต่อ' },
    { beat: 5, clockTime: '05:00', title: 'สัญญาณสุดท้าย', goal: 'ขึ้นเสาสัญญาณ หรือหนีไปท่าเรือ' },
  ],
  endings: [
    { id: 'signal_sent', title: 'ส่งสัญญาณสำเร็จ', conditionSummary: 'กล่องสัญญาณขึ้นถึงเสาบนดาดฟ้าก่อน 05:00 ความช่วยเหลือกำลังมา' },
    { id: 'box_sold', title: 'ไก่ขายกล่องสำเร็จ', conditionSummary: 'ไก่ถือกล่องสัญญาณไปถึงท่าเรือ ภารกิจลับสำเร็จ แต่เมืองยังมืด' },
    { id: 'split_survival', title: 'แยกย้ายเอาตัวรอด', conditionSummary: 'ทุกคนติดอยู่คนละที่ ไม่มีใครส่งสัญญาณได้ แต่รอดมาถึงเช้า' },
    { id: 'city_dark', title: 'เมืองมืดจนเช้า', conditionSummary: 'แบตเตอรี่เสาสัญญาณหมดก่อน เมืองต้องรอความช่วยเหลืออีกหลายวัน' },
  ],
  openingTurn: {
    clockTime: '04:30',
    currentBeat: 1,
    tensionDelta: 10,
    segments: [
      {
        speaker: 'tape',
        mood: 'tense',
        deliveryNote: 'สัญญาณขาดๆ หายๆ เร่งรีบ',
        text: 'ใครได้ยินบ้าง... กล่องสัญญาณตกอยู่ที่โกดังไปรษณีย์ ต้องส่งจากเสาบนดาดฟ้าก่อนตีห้า แบตเหลือไม่มาก',
        spokenText: '[static] ใครได้ยินบ้าง... กล่องสัญญาณตกอยู่ที่โกดังไปรษณีย์... ต้องส่งจากเสาบนดาดฟ้าก่อนตีห้า แบตเหลือไม่มาก',
        pauseMs: 500,
        sfx: 'radio_static',
      },
      {
        speaker: 'narrator',
        mood: 'tense',
        deliveryNote: 'นิ่ง กระชับ',
        text: 'ตลาดเช้าเงียบสนิท ตั้มกับน้ำยืนอยู่ใต้หลังคาแผงผัก พลอยอยู่ที่ท่าเรือ ส่วนไก่หายเข้าซอยหลังตลาดไปตั้งแต่ไฟดับ',
        spokenText: 'ตลาดเช้าเงียบสนิท... ตั้มกับน้ำยืนอยู่ใต้หลังคาแผงผัก พลอยอยู่ที่ท่าเรือ ส่วนไก่หายเข้าซอยหลังตลาดไปตั้งแต่ไฟดับ',
        pauseMs: 400,
        sfx: 'none',
      },
    ],
    choices: [
      { id: 'c1', label: 'ตัดเข้าซอยหลังตลาด ตรงไปโกดังไปรษณีย์' },
      { id: 'c2', label: 'ไปท่าเรือหาพลอยกับลุงเหน่งก่อน' },
      { id: 'c3', label: 'แวะคลินิกถามพี่แนนว่าทางไหนปลอดภัย' },
    ],
    ended: false,
    mode: 'demo',
  },
};
