import type { PlayableCastMember, StoryBlueprint, WorldState } from './types';

type WardZeroBlueprint = StoryBlueprint & {
  innerVoiceMode: boolean;
  playableCast: Array<PlayableCastMember & { startingHp?: number }>;
};

export const WARD_ZERO_GOAL_NODE = 'ambulance_bay';

export const INITIAL_WARD_ZERO_WORLD_STATE: WorldState = {
  location: 'er_room',
  locationLabel: 'ห้อง ER',
  tapeState: 'stopped',
  doorState: 'locked',
  lightsOn: false,
  mintStatus: 'บัวหมดแรงพิงเตียงผ่าตัดในห้องผ่าตัด 2 มีแผลฉีกขาดที่ขาจากอุบัติเหตุ (HP 50/100)',
  knightStatus: 'เสียงฝีเท้าลากพื้นและเสียงรถเข็นดังแว่วจากโถงชั้น 1 ใต้บันไดหนีไฟ',
  inventory: ['ขวานดับเพลิง'],
  activeThreads: [
    'เป้าหมาย: รวมทีมเพื่อนทั้ง 4 คน หาคีย์การ์ดจากห้องหมอโกศล และหนีออกทางทางออกฉุกเฉินก่อนถูกกักกัน',
    'บัวบาดเจ็บหนักอยู่ที่ห้องผ่าตัด 2 ต้องรีบหาทางไปช่วยหรือส่งผ้าพันแผลให้ทัน',
    'เสียงในหัวกระซิบเตือนว่ามีศพเดินได้และผีนางพยาบาลป้วนเปี้ยนอยู่ในโถงชั้นล่างและทางเดินชั้น 2',
  ],
  minutesLeft: 25,
  narrativeFrame: 'storyline',
  sceneMap: {
    currentNodeId: 'er_room',
    nodes: [
      {
        id: 'er_room',
        label: 'ห้อง ER',
        kind: 'room',
        status: 'visited',
        gridX: 0,
        gridY: 0,
        description: 'ห้องฉุกเฉินรกร้าง เตียงเข็นพลิกคว่ำ กลิ่นน้ำยาฆ่าเชื้อคละคลุ้ง',
      },
      {
        id: 'or_room_2',
        label: 'ห้องผ่าตัด 2',
        kind: 'danger',
        status: 'discovered',
        gridX: 1,
        gridY: 0,
        description: 'ไฟผ่าตัดกะพริบติดๆ ดับๆ มีเศษกระจกและคราบเลือดแห้งกรังบนพื้น',
      },
      {
        id: 'floor2_hall',
        label: 'ทางเดินชั้น 2',
        kind: 'room',
        status: 'discovered',
        gridX: 2,
        gridY: 0,
        description: 'ทางเดินแคบยาว ไฟฉุกเฉินสีแดงส่องสลัว เสียงส้นรองเท้าพยาบาลดังแว่วเป็นระยะ',
      },
      {
        id: 'recovery_room',
        label: 'ห้องพักฟื้น',
        kind: 'room',
        status: 'discovered',
        gridX: 3,
        gridY: 0,
        description: 'ห้องผู้ป่วยรวมเก่า มีผู้รอดชีวิตบาดเจ็บหลบซ่อนอยู่หลังม่าน',
      },
      {
        id: 'stairwell',
        label: 'บันไดหนีไฟ',
        kind: 'landmark',
        status: 'hinted',
        gridX: 2,
        gridY: 1,
        description: 'บันไดคอนกรีตเชื่อมชั้น 2 ลงชั้น 1 มีประตูเหล็กกันเชื้อที่ล็อกได้เพียงครั้งเดียว',
      },
      {
        id: 'floor1_hall',
        label: 'โถงชั้น 1',
        kind: 'danger',
        status: 'hinted',
        gridX: 1,
        gridY: 1,
        description: 'โถงต้อนรับมืดสนิท ศพเดินได้ลากขาอยู่ท่ามกลางเก้าอี้รอคิวที่ล้มระเนระนาด',
      },
      {
        id: 'dr_koson_room',
        label: 'ห้องหมอโกศล',
        kind: 'room',
        status: 'hinted',
        gridX: 0,
        gridY: 1,
        description: 'ห้องทำงานแพทย์เวรที่เก็บคีย์การ์ดปลดล็อกทางออกและแฟ้มผลทดลอง Ward Zero',
      },
      {
        id: 'ambulance_bay',
        label: 'ทางออกฉุกเฉิน',
        kind: 'outdoor',
        status: 'hinted',
        gridX: 3,
        gridY: 1,
        description: 'ชานจอดรถพยาบาลด้านนอก ประตูม้วนเหล็กล็อกระบบกักกันเชื้ออัตโนมัติ',
      },
    ],
    edges: [
      { from: 'er_room', to: 'or_room_2' },
      { from: 'or_room_2', to: 'floor2_hall' },
      { from: 'floor2_hall', to: 'recovery_room' },
      { from: 'floor2_hall', to: 'stairwell' },
      { from: 'stairwell', to: 'floor1_hall' },
      { from: 'floor1_hall', to: 'dr_koson_room' },
      { from: 'floor1_hall', to: 'ambulance_bay' },
      { from: 'stairwell', to: 'ambulance_bay', blocked: true },
    ],
    items: [
      {
        id: 'item_fire_axe',
        name: 'ขวานดับเพลิง',
        nodeId: 'er_room',
        status: 'carried',
        hint: 'ใช้พังสิ่งกีดขวางหรือป้องกันตัวจากศพเดินได้',
      },
      {
        id: 'item_bandage',
        name: 'ผ้าพันแผล',
        nodeId: 'or_room_2',
        status: 'carried',
        hint: 'ใช้ห้ามเลือดและฟื้นฟู HP ให้ตัวเองหรือเพื่อนที่บาดเจ็บ',
      },
      {
        id: 'item_flashlight',
        name: 'ไฟฉายฉุกเฉิน',
        nodeId: 'floor2_hall',
        status: 'carried',
        hint: 'ส่องทางเดินมืดและตรวจจับกับดักเศษกระจกหรือสัญญาณเตือนภัย',
      },
      {
        id: 'item_floor1_map',
        name: 'ผังชั้น 1',
        nodeId: 'recovery_room',
        status: 'carried',
        hint: 'ระบุตำแหน่งห้องหมอโกศล โถงชั้น 1 และทางออกฉุกเฉินอย่างละเอียด',
      },
      {
        id: 'item_keycard',
        name: 'คีย์การ์ดปลดล็อกทางออก',
        nodeId: 'dr_koson_room',
        status: 'spotted',
        hint: 'ใช้ปลดล็อกประตูม้วนทางออกฉุกเฉินที่ถูกล็อกด้วยระบบกักกันเชื้อ',
      },
      {
        id: 'item_bio_report',
        name: 'แฟ้มผลทดลอง Ward Zero',
        nodeId: 'dr_koson_room',
        status: 'spotted',
        hint: 'หลักฐานความจริงเรื่องการรั่วไหลของเชื้อชีวภาพที่ทำให้ศพฟื้นคืนชีพ',
      },
    ],
    traps: [
      {
        id: 'trap_or_glass',
        nodeId: 'or_room_2',
        ownerCastId: 'world',
        kind: 'snare',
        armed: true,
        counterItem: 'ผ้าพันแผล',
      },
      {
        id: 'trap_floor1_alarm',
        nodeId: 'floor1_hall',
        ownerCastId: 'world',
        kind: 'alarm',
        armed: true,
        counterItem: 'คีย์การ์ดปลดล็อกทางออก',
      },
    ],
    playerPositions: {
      cast_art: 'er_room',
      cast_bua: 'or_room_2',
      cast_chom: 'floor2_hall',
      cast_dome: 'recovery_room',
    },
    threatNodeId: 'floor1_hall',
  },
};

const WARD_ZERO_DATA: WardZeroBlueprint = {
  id: 'ward-zero',
  title: 'โรงพยาบาลร้างหลังอุบัติเหตุ',
  subtitle: 'Ward Zero · แยกกันตื่นคนละห้อง · เสียงในหัวนำทาง',
  theme: 'classic-horror',
  goal: 'รวมกลุ่มเพื่อนทั้ง 4 คน หาความจริงและคีย์การ์ดในห้องหมอโกศล แล้วหนีออกทางทางออกฉุกเฉินก่อนระบบกักกันปิดตาย',
  deadline: '25 นาที (02:10 → 02:35 น.) ก่อนไฟฟ้าสำรองดับสนิทและฝูงศพเดินได้บุกขึ้นชั้น 2',
  containment:
    'โรงพยาบาลกักกันเชื้อ Ward Zero ถูกล็อกดาวน์หลังการทดลองชีวภาพรั่วไหล ประตูม้วนทางออกฉุกเฉินล็อกอัตโนมัติ ต้องใช้คีย์การ์ดจากห้องหมอโกศลเท่านั้น สัญญาณโทรศัพท์ถูกตัดขาด',
  specialRules: [
    'โหมดเสียงในหัว (Inner Voice): ไม่มีไพม่อนหรือผู้บรรยายกลาง ผู้เล่นแต่ละคนได้ยินเฉพาะเสียงในหัวและเหตุการณ์ในโซนของตัวเองเท่านั้น',
    'ผู้เล่นทั้ง 4 คนฟื้นขึ้นมาคนละห้อง (ห้อง ER, ห้องผ่าตัด 2, ทางเดินชั้น 2, ห้องพักฟื้น) และบัวเริ่มต้นด้วย HP 50/100 จากบาดแผลอุบัติเหตุมอเตอร์ไซค์',
    'ประตูล็อกเหล็กที่บันไดหนีไฟปิดตายได้เพียงครั้งเดียว ผู้เล่นต้องตัดสินใจว่าจะรอช่วยเพื่อนทุกคนหรือชิงล็อกประตูเอาตัวรอดคนเดียว',
    'ศพเดินได้ในโถงชั้น 1 ตอบสนองต่อเสียงดัง ส่วนผีนางพยาบาลที่ทางเดินชั้น 2 ไล่ตามแสงไฟและการเคลื่อนไหวที่ไม่ระวัง',
    'หาก HP ลดลงถึง 0 ตัวละครจะหมดสติและไม่สามารถส่งคำสั่งต่อได้ ต้องรอเพื่อนจบเหตุการณ์',
  ],
  keyClues: [
    'ห้องหมอโกศลที่ชั้น 1 เก็บ “คีย์การ์ดปลดล็อกทางออก” และแฟ้มผลทดลองที่เฉลยต้นตอเชื้อชีวภาพรั่วไหล',
    'เก่ง ผู้รอดชีวิตบาดเจ็บในห้องพักฟื้นรู้ว่าโรงพยาบาลถูกปิดตายเพื่อกักกันเชื้อหลังเกิดอุบัติเหตุในห้องทดลองใต้ดิน',
    'รปภ.ชัยที่โถงชั้น 1 มีพลุไฟล่อศพเดินได้และกุญแจบันไดหนีไฟ แลกกับของจำเป็นหรือความไว้ใจ',
  ],
  setting:
    '02:10 น. หลังแก๊งเพื่อนขี่มอเตอร์ไซค์ประสบอุบัติเหตุชนขอบทางกลางสายฝน ทุกคนตื่นขึ้นมาในโรงพยาบาลกักกันร้างคนละห้อง กลิ่นยาฆ่าเชื้อปนคาวเลือดลอยคลุ้ง และไม่มีเสียงเพื่อนคนไหนตอบรับกลับมา',
  premise:
    'คุณกับเพื่อนรวม 4 คนขี่มอเตอร์ไซค์เที่ยวกลางคืนแล้วเกิดอุบัติเหตุรุนแรง ก่อนจะฟื้นขึ้นมาแยกกันใน “Ward Zero” โรงพยาบาลร้างที่ถูกปิดตายหลังเชื้อทดลองชีวภาพรั่วไหล — มีเพียงเสียงในหัวของคุณเองที่คอยกระซิบนำทางให้เอาตัวรอดออกไป',
  openingSummary:
    '02:10 น. คุณสะดุ้งตื่นในห้อง ER เพียงลำพังหลังอุบัติเหตุมอเตอร์ไซค์ เพื่อนอีก 3 คนถูกแยกไปอยู่คนละห้อง ขณะที่เสียงศพเดินได้และผีนางพยาบาลดังแว่วทั่วโรงพยาบาลร้าง',
  ambience: 'room',
  innerVoiceMode: true,
  companionMode: {
    enabled: false,
    name: 'เสียงในหัว',
    personality: 'สัญชาตญาณเอาตัวรอดในหัวของผู้เล่นเอง สุขุม เฉียบขาด คอยเตือนภัยและชี้ทางเลือกสั้นๆ',
    speechStyle: 'ภาษาไทยมุมมองบุคคลที่หนึ่ง พูดกับผู้เล่นโดยตรงสั้นกระชับ ไม่เกิน 2 ประโยค ไม่เล่าเหตุการณ์ของโซนอื่น',
  },
  truthSheet: `ความจริงของเรื่อง (Truth Sheet — Ward Zero: Hospital Bio-Leak Split Spawn):
1. ต้นเหตุ: แก๊งเพื่อน 4 คน (อาร์ต, บัว, ชม, โดม) ขี่มอเตอร์ไซค์ประสบอุบัติเหตุแล้วถูกเคลื่อนย้ายมาทิ้งไว้ในโรงพยาบาลกักกันร้าง Ward Zero ก่อนตื่นขึ้นมาแยกกัน 4 โซน
2. แผนที่ 8 โซน: er_room (ห้อง ER จุดเกิดอาร์ต ถือขวานดับเพลิง), or_room_2 (ห้องผ่าตัด 2 จุดเกิดบัว HP 50/100 ถือผ้าพันแผล มีกับดักเศษกระจก), floor2_hall (ทางเดินชั้น 2 จุดเกิดชม ถือไฟฉายฉุกเฉิน เสี่ยงเจอผีนางพยาบาล), recovery_room (ห้องพักฟื้น จุดเกิดโดม ถือผังชั้น 1 พบเก่งผู้รอดชีวิตบาดเจ็บ), stairwell (บันไดหนีไฟ มีประตูเหล็กกันเชื้อล็อกได้ครั้งเดียว), floor1_hall (โถงชั้น 1 มีศพเดินได้กับสัญญาณเตือนภัย พบ รปภ.ชัย), dr_koson_room (ห้องหมอโกศล มีคีย์การ์ดปลดล็อกทางออกและแฟ้มผลทดลอง), ambulance_bay (ทางออกฉุกเฉิน ต้องใช้คีย์การ์ดเปิด).
3. ภัยคุกคาม: ศพเดินได้ (ตอบสนองต่อเสียงและสัญญาณเตือนภัยในโถงชั้น 1) และผีนางพยาบาล (โผล่ตามทางเดินชั้น 2 เมื่อเดินเสียงดังหรือส่องไฟตรงๆ).
4. NPC สำคัญ: เก่ง (ผู้รอดชีวิตบาดเจ็บในห้องพักฟื้น รู้ความจริงว่าเชื้อชีวภาพรั่วไหลจากชั้นใต้ดินและอ้อนวอนให้พาหนีไปด้วยกัน), หมอโกศล (บันทึกเสียงและเบาะแสในห้องหมอโกศล เรื่องคีย์การ์ดทางออกฉุกเฉิน), รปภ.ชัย (โถงชั้น 1 พ่อค้า/ผู้ให้ข้อมูล แลกพลุไฟล่อศพเดินได้กับกุญแจบันไดหนีไฟ).
5. ปมตัดสินใจ: ประตูบันไดหนีไฟล็อกได้ครั้งเดียว หากผู้เล่นชิงล็อกประตูทิ้งเพื่อนไว้จะเข้าสู่ฉากจบ sole_survivor_lockout หากพาเพื่อนและผู้รอดชีวิตหนีออกทาง ambulance_bay พร้อมคีย์การ์ดจะเข้าสู่ฉากจบ escape_together หาก HP เหลือ 0 จะจบด้วย overrun_hp_zero.
6. กฎโหมดเสียงในหัว (Inner Voice): บรรยายแบบเสียงในหัวส่วนตัวของโซนนั้นเท่านั้น ห้ามเฉลยสิ่งที่เกิดในโซนอื่นที่ตัวละครมองไม่เห็น.`,
  initialWorldState: INITIAL_WARD_ZERO_WORLD_STATE,
  playableCast: [
    {
      id: 'cast_art',
      name: 'อาร์ต',
      title: 'สายบุกเบิก',
      personality: 'ใจถึง กล้าเปิดทางและตัดสินใจเร็วเวลาคับขัน',
      archetype: 'bold',
      startingNodeId: 'er_room',
      startingItems: ['ขวานดับเพลิง'],
      startingHp: 100,
      skill: {
        id: 'art_breach',
        title: 'ผ่าทางฉุกเฉิน',
        bonusHint: '+2 เมื่อพังประตู ป้องกันตัว หรือลุยฝ่าศพเดินได้',
        keywords: ['ขวาน', 'ฟัน', 'พัง', 'บุก', 'ฝ่า'],
      },
      voiceSpeakerId: 'narrator',
    },
    {
      id: 'cast_bua',
      name: 'บัว',
      title: 'ผู้บาดเจ็บจากอุบัติเหตุ',
      personality: 'อดทน รอบคอบ แม้เจ็บขาแต่ยังพยายามประคองสติ',
      archetype: 'support',
      startingNodeId: 'or_room_2',
      startingItems: ['ผ้าพันแผล'],
      startingHp: 50,
      skill: {
        id: 'bua_first_aid',
        title: 'ปฐมพยาบาลฉุกเฉิน',
        bonusHint: '+2 เมื่อพันแผล ห้ามเลือด หรือประคองเพื่อน',
        keywords: ['พันแผล', 'รักษา', 'ห้ามเลือด', 'ช่วย', 'พยุง'],
      },
      voiceSpeakerId: 'mint',
    },
    {
      id: 'cast_chom',
      name: 'ชม',
      title: 'สายส่องทาง',
      personality: 'ช่างสังเกต หูไว มักเห็นเงาและกับดักก่อนใคร',
      archetype: 'cautious',
      startingNodeId: 'floor2_hall',
      startingItems: ['ไฟฉายฉุกเฉิน'],
      startingHp: 100,
      skill: {
        id: 'chom_scout',
        title: 'ส่องความมืด',
        bonusHint: '+2 เมื่อส่องไฟ ตรวจกับดัก หรือย่องหลบผีนางพยาบาล',
        keywords: ['ไฟฉาย', 'ส่อง', 'ตรวจ', 'ย่อง', 'หลบ'],
      },
      voiceSpeakerId: 'tape',
    },
    {
      id: 'cast_dome',
      name: 'โดม',
      title: 'สายอ่านแผนที่',
      personality: 'นิ่ง คิดเป็นระบบ ชอบคำนวณเส้นทางหนีที่ปลอดภัยสุด',
      archetype: 'planner',
      startingNodeId: 'recovery_room',
      startingItems: ['ผังชั้น 1'],
      startingHp: 100,
      skill: {
        id: 'dome_route',
        title: 'ถอดผังโรงพยาบาล',
        bonusHint: '+2 เมื่ออ่านผัง วางแผน หรือหาเส้นทางเชื่อมโซน',
        keywords: ['ผัง', 'แผนที่', 'เส้นทาง', 'วางแผน', 'เช็ก'],
      },
      voiceSpeakerId: 'knight',
    },
  ],
  npcs: [
    {
      id: 'npc_survivor_keng',
      name: 'เก่ง (ผู้รอดชีวิตบาดเจ็บ)',
      nodeId: 'recovery_room',
      archetype: 'informant',
      maxTurns: 2,
      stockItems: ['ยาแก้ปวดฉุกเฉิน'],
      knownClues: [
        'เชื้อชีวภาพรั่วไหลจากห้องทดลองใต้ดินของโรงพยาบาลจนศพในตึกเริ่มลุกเดินได้',
        'ขอร้อง พาฉันหนีออกทางทางออกฉุกเฉินไปด้วยกันเถอะ อย่าทิ้งฉันไว้ที่นี่',
      ],
      voiceSpeakerId: 'mint',
    },
    {
      id: 'npc_dr_koson',
      name: 'หมอโกศล',
      nodeId: 'dr_koson_room',
      archetype: 'informant',
      maxTurns: 2,
      stockItems: ['คีย์การ์ดปลดล็อกทางออก', 'แฟ้มผลทดลอง Ward Zero'],
      knownClues: [
        'ทางออกฉุกเฉินถูกล็อกด้วยระบบกักกันเชื้อ ต้องใช้คีย์การ์ดในห้องหมอโกศลปลดล็อกเท่านั้น',
        'ผีนางพยาบาลที่ทางเดินชั้นสองจะพุ่งเข้าใส่เมื่อได้ยินเสียงกรีดร้องหรือโดนแสงไฟส่องตรงหน้า',
      ],
      voiceSpeakerId: 'knight',
    },
    {
      id: 'npc_security_chai',
      name: 'รปภ.ชัย',
      nodeId: 'floor1_hall',
      archetype: 'trader',
      maxTurns: 2,
      stockItems: ['พลุไฟล่อศพเดินได้', 'กุญแจบันไดหนีไฟ'],
      knownClues: [
        'ประตูเหล็กบันไดหนีไฟล็อกตายได้ครั้งเดียว ถ้าปิดก่อนเพื่อนลงมา เพื่อนจะติดอยู่ข้างบนทันที',
      ],
      voiceSpeakerId: 'tape',
    },
  ],
  cast: {
    narrator: {
      id: 'narrator',
      name: 'เสียงในหัว',
      gender: 'male',
      role: 'เสียงสัญชาตญาณส่วนตัวของผู้เล่นแต่ละคน',
      voiceName: 'Charon',
      voiceDescription: 'ทุ้ม ใกล้หู นิ่งแต่กดดัน พูดกระชับแบบเสียงในความคิด',
      register: 'narrator',
      dspProfile: 'room_human',
    },
    mint: {
      id: 'mint',
      name: 'บัว / ผู้รอดชีวิต',
      gender: 'female',
      role: 'เพื่อนผู้บาดเจ็บและผู้รอดชีวิตในห้องพักฟื้น',
      voiceName: 'Aoede',
      voiceDescription: 'เหนื่อยล้า เสียงสั่นกลัวแต่พยายามคุมสติ',
      register: 'peer',
      dspProfile: 'room_human',
    },
    knight: {
      id: 'knight',
      name: 'หมอโกศล / โดม',
      gender: 'male',
      role: 'แพทย์เวรและข้อมูลแผนกักกัน Ward Zero',
      voiceName: 'Fenrir',
      voiceDescription: 'จริงจัง เคร่งขรึม เหมือนแพทย์ที่กำลังซ่อนความจริงร้ายแรง',
      register: 'senior_polite',
      dspProfile: 'intercom',
    },
    tape: {
      id: 'tape',
      name: 'รปภ.ชัย / เสียงตามสาย',
      gender: 'male',
      role: 'เสียงประกาศฉุกเฉินและเสียงลากเท้าในความมืด',
      voiceName: 'Kore',
      voiceDescription: 'แผ่วเบา ซ่าเล็กน้อย สะท้อนก้องตามทางเดินโรงพยาบาลร้าง',
      register: 'formal_guard',
      dspProfile: 'digital_recorder',
    },
  },
  beats: [
    {
      beat: 1,
      clockTime: '02:10',
      title: 'ฟื้นคนละห้องหลังอุบัติเหตุ',
      goal: 'ตั้งสติในห้องที่ตื่นขึ้นมาคนเดียว ฟังเสียงในหัว และตัดสินใจสำรวจหรือเชื่อมทางไปหาเพื่อน',
    },
    {
      beat: 2,
      clockTime: '02:15',
      title: 'ทางเดินชั้น 2 และเงาพยาบาล',
      goal: 'หลบเลี่ยงผีนางพยาบาล ช่วยเหลือบัวที่บาดเจ็บ (HP 50) และพบเก่งผู้รอดชีวิตในห้องพักฟื้น',
    },
    {
      beat: 3,
      clockTime: '02:20',
      title: 'ทางเลือกที่บันไดหนีไฟ',
      goal: 'ฝ่าลงสู่โถงชั้น 1 หรือเผชิญปมตัดสินใจว่าจะเปิดทางรอเพื่อนหรือปิดประตูล็อกกันภัย',
    },
    {
      beat: 4,
      clockTime: '02:28',
      title: 'ห้องหมอโกศลและความจริง',
      goal: 'ค้นหาคีย์การ์ดปลดล็อกทางออกและแฟ้ม Ward Zero พร้อมรับมือศพเดินได้และกับดักเสียงเตือนภัย',
    },
    {
      beat: 5,
      clockTime: '02:35',
      title: 'ทางออกฉุกเฉิน',
      goal: 'ปลดล็อกประตูม้วนทางออกฉุกเฉินและตัดสินชะตาว่าจะหนีรอดไปด้วยกันหรือทิ้งใครไว้ข้างหลัง',
    },
  ],
  endings: [
    {
      id: 'escape_together',
      title: 'หนีรอดไปด้วยกัน (True Ending)',
      conditionSummary:
        'รวบรวมคีย์การ์ดจากห้องหมอโกศล ประคองเพื่อนที่บาดเจ็บและผู้รอดชีวิตฝ่าทางออกฉุกเฉินออกมาได้พร้อมกัน',
    },
    {
      id: 'sole_survivor_lockout',
      title: 'ผู้รอดชีวิตเพียงลำพัง (Dark Ending)',
      conditionSummary:
        'เลือกปิดล็อกประตูเหล็กบันไดหนีไฟหรือทางออกฉุกเฉินทิ้งเพื่อนไว้ข้างหลังเพื่อเอาตัวรอดคนเดียว',
    },
    {
      id: 'overrun_hp_zero',
      title: 'ถูกฝูงศพเดินได้กลืนกิน (Bad Ending)',
      conditionSummary:
        'HP ลดเหลือ 0 จากบาดแผล กับดักเศษกระจก การเผชิญหน้าศพเดินได้ หรือถูกผีนางพยาบาลไล่ต้อนจนหมดสติ',
    },
    {
      id: 'quarantine_trapped',
      title: 'ติดตายใน Ward Zero (Neutral Ending)',
      conditionSummary:
        'หมดเวลา 02:35 น. ก่อนเปิดทางออกฉุกเฉินได้สำเร็จ ระบบกักกันปิดตายทั้งโรงพยาบาลตลอดไป',
    },
  ],
  openingTurn: {
    clockTime: '02:10',
    currentBeat: 1,
    tensionDelta: 18,
    segments: [
      {
        speaker: 'narrator',
        mood: 'eerie',
        deliveryNote: 'เสียงในหัวพูดช้า ใกล้หู สงบแต่กดดัน',
        text: 'ตีสองสิบนาที... เสียงรถล้มกลางสายฝนยังดังก้องอยู่ในหัว แต่พอลืมตาขึ้นกลับเป็นเพดานห้อง ER ที่เย็นเฉียบ ไม่มีเพื่อนสักคนอยู่ตรงนี้',
        spokenText:
          '[pauses] ตีสองสิบนาที... เสียงรถล้มกลางสายฝนยังดังก้องอยู่ในหัว... แต่พอลืมตาขึ้นกลับเป็นเพดานห้องอีอาร์ที่เย็นเฉียบ ไม่มีเพื่อนสักคนอยู่ตรงนี้',
        pauseMs: 450,
        sfx: 'heartbeat_spike',
      },
      {
        speaker: 'narrator',
        mood: 'whisper',
        deliveryNote: 'กระซิบเตือนภัยสั้นกระชับ มุมมองบุคคลที่หนึ่ง',
        text: 'ข้างผนังมีขวานดับเพลิงแขวนอยู่ ส่วนหลังประตูเชื่อมกับห้องผ่าตัดสองมีเสียงหอบหายใจแผ่วๆ ปนเสียงเท้าลากพื้นจากชั้นล่าง ฉันควรคว้าขวานแล้วแง้มดูห้องข้างๆ หรือสำรวจรอบห้องก่อนดี',
        spokenText:
          'ข้างผนังมีขวานดับเพลิงแขวนอยู่... ส่วนหลังประตูเชื่อมกับห้องผ่าตัดสองมีเสียงหอบหายใจแผ่วๆ ปนเสียงเท้าลากพื้นจากชั้นล่าง [pauses] ฉันควรคว้าขวานแล้วแง้มดูห้องข้างๆ หรือสำรวจรอบห้องก่อนดี',
        pauseMs: 450,
        sfx: 'door_creak',
      },
    ],
    choices: [
      {
        id: 'open_or_room_2',
        label: 'คว้าขวานดับเพลิงแล้วแง้มประตูเข้าไปตรวจห้องผ่าตัด 2',
      },
      {
        id: 'listen_at_door',
        label: 'แนบหูฟังเสียงลากเท้าและเสียงหอบหลังประตูก่อนขยับตัว',
      },
      {
        id: 'search_er_supplies',
        label: 'สำรวจตู้ยาและเตียงในห้อง ER เผื่อพบเบาะแสว่าใครพาพวกเรามาที่นี่',
      },
    ],
    ended: false,
    mode: 'demo',
  },
};

export const WARD_ZERO_BLUEPRINT: StoryBlueprint = WARD_ZERO_DATA;
