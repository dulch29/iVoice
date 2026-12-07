import type {
  DirectorTurnResponse,
  GameState,
  StoryBlueprint,
  WorldState,
} from './types';

export const INITIAL_CLUBROOM_WORLD_STATE: WorldState = {
  location: 'clubroom',
  locationLabel: 'ห้องชมรมชั้น 4',
  tapeState: 'playing',
  doorState: 'locked',
  lightsOn: true,
  mintStatus: 'ตื่นตระหนกอยู่ใกล้ประตู',
  knightStatus: 'ยืนนิ่งอยู่ข้างโต๊ะเครื่องอัดเสียง',
  inventory: ['มือถือ (แบต 18%)'],
  activeThreads: [
    'ประตูทางออกล็อกจากด้านในเอง',
    'เครื่องอัดเสียงหมุนเองและมีเสียงพี่พราว',
  ],
  minutesLeft: 15,
};

export const CLUBROOM_404_BLUEPRINT: StoryBlueprint = {
  id: 'clubroom-404',
  title: 'ห้องชมรมชั้น 4 หลังเที่ยงคืน',
  subtitle: 'Clubroom 404 After Midnight',
  setting:
    '23:45 น. ฝนตกหนัก ตึกเรียนเก่าชั้น 4 ไฟดับเกือบทั้งชั้น มีเพียงเสียงฝนและเครื่องอัดเสียงเก่าบนโต๊ะ',
  premise:
    'คุณกับเพื่อนอีก 2 คน (มิ้นต์ และ ไนท์) แอบกลับมาเอาของในห้องชมรมชั้น 4 ตอนเกือบเที่ยงคืน แต่ประตูทางออกล็อกเอง และเครื่องอัดเสียงเก่าเปิดเล่นเสียงของ “พี่พราว” อดีตประธานชมรมที่หายสาบสูญเมื่อ 3 ปีก่อน',
  openingSummary:
    '23:45 ประตูห้องชมรมชั้น 4 ล็อกเอง เครื่องอัดเสียงเล่นเสียงกระซิบของพี่พราว',
  truthSheet: `ความจริงที่ห้ามขัดแย้ง (Truth Sheet):
1. เหตุการณ์เมื่อ 3 ปีก่อน: คืนหนึ่งเกิดไฟไหม้ในห้องเก็บของหลังห้องชมรมชั้น 4 "ไนท์" ตื่นตระหนกวิ่งหนีลงมาแล้วล็อกประตูหนีไฟจากด้านนอกโดยไม่รู้ว่า "พี่พราว" (อดีตประธานชมรม) ยังติดอยู่ข้างใน
2. ความลับของไนท์: ไนท์รู้เรื่องเครื่องอัดเสียงและรหัสห้องเก็บเทป เพราะแอบขึ้นมาซ่อมเครื่องเมื่อเดือนก่อนด้วยความรู้สึกผิด แต่ไม่กล้าบอกความจริงทั้งหมด
3. ความลับของมิ้นต์: มิ้นต์ดูกลัวที่สุดและคอยเร่งให้หนี แต่ความจริงที่น่าขนลุกคือเมื่อแสงไฟส่องผ่านตัวเธอ... เธอไม่มีเงาบนพื้น (หากผู้เล่นสังเกตหรือตรวจสอบเงา/ตัวตนของมิ้นต์ หรือเชื่อมิ้นต์จนถึงที่สุด ความจริงนี้จะเผยออกมา)
4. วัตถุและสถานที่สำคัญ:
   - ห้องชมรมชั้น 4 (clubroom): โต๊ะประธานชมรม (ลิ้นชักมีสมุดบันทึกชมรมหน้าสุดท้ายที่ถูกฉีก), เครื่องอัดเสียงเก่า (ใต้เครื่องมีป้ายชื่อชมรมเปื้อนเขม่าไฟของพี่พราวตกอยู่), หน้าต่างบานเกล็ดเก่าสูง 4 ชั้น (ข้างนอกฝนตกหนัก ตกลงไปอันตรายถึงชีวิต)
   - ห้องเก็บของด้านใน (storage_room): มีรอยไหม้เก่าบนผนังและกลิ่นควันจางๆ
   - โถงทางเดินชั้น 4 (hallway): หากพังประตูหรือสะเดาะกลอนออกไปได้ จะเจอทางเดินมืดสนิท บันไดหนีไฟถูกล็อกโซ่จากด้านนอก ตึกเงียบสงัด`,
  initialWorldState: INITIAL_CLUBROOM_WORLD_STATE,
  cast: {
    narrator: {
      id: 'narrator',
      name: 'ผู้บรรยาย',
      gender: 'male',
      role: 'Narrator',
      voiceName: 'Charon',
      voiceDescription: 'ทุ้ม นิ่ง ช้า เว้นจังหวะเงียบเพื่อสร้างความระแวง',
    },
    mint: {
      id: 'mint',
      name: 'มิ้นต์',
      gender: 'female',
      role: 'เพื่อนสนิทสายตื่นตระหนก',
      voiceName: 'Aoede',
      voiceDescription: 'เสียงสั่น หายใจถี่ พูดเร็วเวลาลนลาน',
    },
    knight: {
      id: 'knight',
      name: 'ไนท์',
      gender: 'male',
      role: 'เพื่อนร่วมชมรมสายนิ่ง',
      voiceName: 'Fenrir',
      voiceDescription:
        'นิ่งผิดปกติ เสียงต่ำ เหมือนรู้อะไรบางอย่างที่ยังไม่ยอมพูด',
    },
    tape: {
      id: 'tape',
      name: 'เสียงจากเทป (พี่พราว)',
      gender: 'female',
      role: 'อดีตประธานชมรมที่หายสาบสูญ',
      voiceName: 'Kore',
      voiceDescription:
        'เสียงกระซิบปนซ่าวิทยุ ค่อยๆ เปลี่ยนจากเศร้าเป็นหลอนและใกล้เข้ามา',
    },
  },
  beats: [
    {
      beat: 1,
      clockTime: '23:45',
      title: 'เทปเปิดเอง',
      goal: 'แนะนำบรรยากาศห้องชมรมปิดตายและเสียงกระซิบของพี่พราวจากเครื่องเล่นเทป',
    },
    {
      beat: 2,
      clockTime: '23:50',
      title: 'เสียงฝีเท้าและพิรุธ',
      goal: 'มีเสียงเคาะหรือฝีเท้าหน้าห้อง พร้อมเบาะแสแรกที่ชี้ว่าคำพูดของใครบางคนไม่ตรงความจริง',
    },
    {
      beat: 3,
      clockTime: '23:55',
      title: 'ไฟดับและสายปริศนา',
      goal: 'ไฟดับวูบ มีเหตุการณ์ระทึกในความมืด และหลักฐานจากเหตุการณ์เมื่อ 3 ปีก่อน',
    },
    {
      beat: 4,
      clockTime: '23:59',
      title: 'การเผชิญหน้าก่อนเที่ยงคืน',
      goal: 'บีบให้ผู้เล่นต้องเลือกเชื่อใคร เปิดโปงความจริง หรือคืนของสำคัญให้พี่พราว',
    },
    {
      beat: 5,
      clockTime: '00:00',
      title: 'บทสรุปหลังเที่ยงคืน',
      goal: 'ปิดเรื่องอย่างทรงพลังตามการตัดสินใจและเบาะแสที่ผู้เล่นค้นพบ',
    },
  ],
  endings: [
    {
      id: 'ending_release',
      title: 'ปลดปล่อย (True Ending)',
      conditionSummary:
        'เปิดโปงความจริงเมื่อ 3 ปีก่อนและปลดปล่อยพี่พราวได้ก่อน 00:00 น.',
    },
    {
      id: 'ending_no_shadow',
      title: 'คนที่ไม่ได้กลับบ้าน (Dark Twist)',
      conditionSummary:
        'เชื่อผิดคนจนถึงเที่ยงคืน และพบความจริงว่าใครบางคนในห้องไม่มีเงา',
    },
    {
      id: 'ending_same_tape',
      title: 'เทปม้วนเดิม (Secret Ending)',
      conditionSummary:
        'เก็บเบาะแสครบและใช้วิธีคิดนอกกรอบ จนได้ยินเสียงของตัวเองในม้วนเทป',
    },
    {
      id: 'ending_reckless_fate',
      title: 'พลัดตกชั้นสี่ (Early Bad Ending)',
      conditionSummary:
        'ตัดสินใจเสี่ยงอันตรายสุดโต่ง (เช่น ปีนหรือกระโดดออกนอกหน้าต่างชั้น 4 ท่ามกลางพายุฝน) จนจบลงก่อนเที่ยงคืน',
    },
    {
      id: 'ending_escaped_unfinished',
      title: 'หนีพ้นแต่ไม่จบ (Unresolved Ending)',
      conditionSummary:
        'พังประตูหรือหาทางหนีออกจากห้องชมรมได้สำเร็จโดยไม่คลี่คลายปมของพี่พราว แต่เสียงกระซิบยังคงตามติดกลับบ้าน',
    },
  ],
  openingTurn: {
    clockTime: '23:45',
    currentBeat: 1,
    tensionDelta: 15,
    trustDelta: { mint: 0, knight: 0 },
    newClues: [],
    segments: [
      {
        speaker: 'narrator',
        mood: 'calm',
        deliveryNote: 'พูดช้า นิ่ง เป็นกันเองแบบเล่าจากมุมมองบุคคลที่หนึ่ง',
        text: 'ห้าทุ่มสี่สิบห้า... คุณกับเพื่อนอีกสองคน — มิ้นต์ กับ ไนท์ — แอบขึ้นมาเคลียร์ของเก่าที่ห้องชมรมถ่ายภาพชั้นสี่ก่อนตึกปิด เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งแล้ว',
        spokenText:
          'ห้าทุ่มสี่สิบห้า... [pauses] คุณกับเพื่อนอีกสองคน มิ้นต์ กับ ไนท์ แอบขึ้นมาเคลียร์ของเก่าที่ห้องชมรมถ่ายภาพชั้นสี่ก่อนตึกปิด... เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งแล้ว',
        audioUrl: '/audio/voices/clubroom-404/open-0.wav',
        pauseMs: 500,
        sfx: 'none',
      },
      {
        speaker: 'mint',
        mood: 'tense',
        deliveryNote: 'เริ่มพูดปกติแล้วชะงัก เสียงเริ่มสั่น คุยกับผู้เล่นตรงๆ',
        text: 'นี่ เธอช่วยเก็บกล่องตรงโต๊ะนั้นทีนะ จะได้รีบกลับก่อนฝนหนัก... เอ๊ะ เดี๋ยว เมื่อกี้ได้ยินเสียงกลอนประตูดังกริ๊กป่ะ เหมือนมันล็อกเองเลยอ่ะ ลองไปดูหน่อยดิ',
        spokenText:
          'นี่... เธอช่วยเก็บกล่องตรงโต๊ะนั้นทีนะ จะได้รีบกลับก่อนฝนหนัก [pauses] เอ๊ะ เดี๋ยว... [nervous] เมื่อกี้ได้ยินเสียงกลอนประตูดังกริ๊กป่ะ... เหมือนมันล็อกเองเลยอ่ะ ลองไปดูหน่อยดิ',
        audioUrl: '/audio/voices/clubroom-404/open-1.wav',
        pauseMs: 450,
        sfx: 'door_lock',
      },
      {
        speaker: 'tape',
        mood: 'whisper',
        deliveryNote: 'เสียงเครื่องเล่นเทปหมุนดังคลิก ตามด้วยเสียงกระซิบแผ่วๆ สั้นๆ',
        text: 'อย่าเพิ่งกลับ... มีคนในห้องนี้ยังไม่ได้กลับบ้าน...',
        spokenText:
          '[whispers] อย่าเพิ่งกลับ... [pauses] มีคนในห้องนี้... ยังไม่ได้กลับบ้าน...',
        audioUrl: '/audio/voices/clubroom-404/open-2.mp3',
        pauseMs: 700,
        sfx: 'whisper_sting',
      },
      {
        speaker: 'knight',
        mood: 'tense',
        deliveryNote: 'น้ำเสียงนิ่งเกินไป กดต่ำ หันมาบอกผู้เล่นตรงๆ',
        text: 'เฮ้ย อย่าเพิ่งไปแตะเครื่องอัดเสียงนะ... แกได้ยินใช่ไหม เมื่อกี้มันเสียงพี่พราว',
        spokenText:
          'เฮ้ย อย่าเพิ่งไปแตะเครื่องอัดเสียงนะ... [pauses] แกได้ยินใช่ไหม... เมื่อกี้มันเสียงพี่พราว',
        audioUrl: '/audio/voices/clubroom-404/open-3.mp3',
        pauseMs: 450,
        sfx: 'none',
      },
    ],
    choices: [
      { id: 'check_door', label: 'เดินไปลองบิดลูกบิดประตูดูว่าล็อกจริงไหม' },
      { id: 'stop_tape', label: 'เอื้อมมือไปกดหยุดเครื่องอัดเสียงบนโต๊ะ' },
      { id: 'ask_knight', label: 'หันไปถามไนท์ตรงๆ ว่าทำไมรู้จักเสียงในเทป' },
    ],
    worldState: INITIAL_CLUBROOM_WORLD_STATE,
    ended: false,
    mode: 'demo',
  },
};

export function createInitialGameState(): GameState {
  return {
    storyId: CLUBROOM_404_BLUEPRINT.id,
    clockTime: '23:45',
    currentBeat: 1,
    turnCount: 1,
    tension: 25,
    trust: {
      mint: 50,
      knight: 50,
    },
    cluesFound: [],
    history: [
      {
        role: 'director',
        summary:
          '23:45 ประตูห้องชมรมชั้น 4 ล็อกเอง เครื่องอัดเสียงเล่นเสียงกระซิบของพี่พราว',
      },
    ],
    worldState: {
      ...INITIAL_CLUBROOM_WORLD_STATE,
      inventory: [...INITIAL_CLUBROOM_WORLD_STATE.inventory],
      activeThreads: [...INITIAL_CLUBROOM_WORLD_STATE.activeThreads],
    },
    ended: false,
  };
}

/**
 * Handcrafted branching Demo Mode fallback with natural Thai radio-drama
 * pacing and ElevenLabs audio tags ([whispers], [nervous], [pauses], ...).
 */
export function getDemoNextTurn(
  state: GameState,
  playerInput: string,
  targetBeat?: number
): DirectorTurnResponse {
  const input = playerInput.toLowerCase();
  const nextBeat = targetBeat ?? Math.min(5, state.currentBeat + 1);

  if (nextBeat === 2) {
    const checkedKnight =
      input.includes('ไนท์') ||
      input.includes('ฟัง') ||
      input.includes('เทป');

    return {
      clockTime: '23:50',
      currentBeat: 2,
      tensionDelta: 18,
      trustDelta: checkedKnight
        ? { knight: -15, mint: 5 }
        : { mint: -5, knight: 5 },
      newClues: [
        checkedKnight
          ? 'ไนท์รู้รหัสห้องเก็บเทปทั้งที่เพิ่งเข้าชมรมปีนี้'
          : 'กุญแจห้องล็อกจากด้านใน แต่ไม่มีรอยงัดแงะ',
      ],
      segments: [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'นิ่งและกดดัน จังหวะช้าลงก่อนเสียงเคาะ',
          text: 'เสียงฝีเท้าเปียกน้ำดังขึ้นหน้าประตูห้องชมรม ทั้งที่ตึกนี้ปิดไฟหมดแล้วตั้งแต่สี่ทุ่ม',
          spokenText:
            'เสียงฝีเท้าเปียกน้ำดังขึ้นหน้าประตูห้องชมรม... [pauses] ทั้งที่ตึกนี้ปิดไฟหมดแล้วตั้งแต่สี่ทุ่ม',
          pauseMs: 550,
          sfx: 'footsteps',
        },
        {
          speaker: 'mint',
          mood: 'panic',
          deliveryNote: 'กระซิบเสียงสั่น แทบจะร้องไห้',
          text: 'ได้ยินไหม... มีคนยืนอยู่หน้าห้องจริงๆ ด้วย ทำไมไนท์ไม่ตกใจเลยล่ะ!',
          spokenText:
            '[whispers] ได้ยินไหม... มีคนยืนอยู่หน้าห้องจริงๆ ด้วย... [nervous] ทำไมไนท์ไม่ตกใจเลยล่ะ!',
          pauseMs: 400,
          sfx: 'knock',
        },
        {
          speaker: 'knight',
          mood: 'eerie',
          deliveryNote: 'พูดช้าๆ เรียบเฉย เหมือนกำลังสารภาพครึ่งเดียว',
          text: checkedKnight
            ? 'ฉันเคยขึ้นมาซ่อมเครื่องเล่นเทปนี่เมื่อเดือนก่อน... แต่ไม่คิดว่าจะยังมีม้วนนี้อยู่'
            : 'เงียบก่อน... ถ้าเราส่งเสียงดัง เดี๋ยวมันรู้ว่าเรายังไม่เปิดประตู',
          spokenText: checkedKnight
            ? 'ฉันเคยขึ้นมาซ่อมเครื่องเล่นเทปนี่เมื่อเดือนก่อน... [pauses] แต่ไม่คิดว่าจะยังมีม้วนนี้อยู่'
            : '[whispers] เงียบก่อน... ถ้าเราส่งเสียงดัง... เดี๋ยวมันรู้ว่าเรายังไม่เปิดประตู',
          pauseMs: 650,
          sfx: 'none',
        },
      ],
      choices: [
        {
          id: 'press_knight',
          label: 'จี้ถามไนท์ว่าทำไมถึงรู้จักเสียงพี่พราวดีขนาดนี้',
        },
        {
          id: 'search_desk',
          label: 'แอบค้นลิ้นชักโต๊ะประธานชมรมหาหลักฐาน',
        },
        { id: 'call_security', label: 'ลองหยิบมือถือโทรหา รปภ. ชั้นล่าง' },
      ],
      ended: false,
      mode: 'demo',
    };
  }

  if (nextBeat === 3) {
    const searchedDesk =
      input.includes('ค้น') ||
      input.includes('ลิ้นชัก') ||
      input.includes('หลักฐาน') ||
      input.includes('จี้');

    return {
      clockTime: '23:55',
      currentBeat: 3,
      tensionDelta: 22,
      trustDelta: searchedDesk ? { knight: -10 } : { mint: -10 },
      newClues: [
        searchedDesk
          ? 'สมุดบันทึกชมรมหน้าสุดท้ายถูกฉีก และมีชื่อ "ไนท์" อยู่ในเหตุการณ์ปี 2566'
          : 'สายโทรเข้าจากเบอร์ที่ถูกยกเลิกไปแล้วเมื่อ 3 ปีก่อน',
      ],
      segments: [
        {
          speaker: 'narrator',
          mood: 'panic',
          deliveryNote: 'เร็วขึ้นเล็กน้อย หนักแน่นตอนไฟดับ',
          text: 'หลอดไฟนีออนกะพริบสองครั้งก่อนดับสนิท ทั้งห้องจมลงในความมืด เหลือเพียงแสงหน้าจอมือถือที่สั่นครืดขึ้นมาเอง',
          spokenText:
            'หลอดไฟนีออนกะพริบสองครั้ง... ก่อนดับสนิท [pauses] ทั้งห้องจมลงในความมืด... เหลือเพียงแสงหน้าจอมือถือที่สั่นครืดขึ้นมาเอง',
          pauseMs: 550,
          sfx: 'power_out',
        },
        {
          speaker: 'mint',
          mood: 'whisper',
          deliveryNote: 'เสียงหายใจหอบ ใกล้ไมค์',
          text: 'สายเข้า... ชื่อบนหน้าจอมันเขียนว่า “พราว”... อย่ารับนะ ขอร้อง!',
          spokenText:
            '[gasps] สายเข้า... [whispers] ชื่อบนหน้าจอมันเขียนว่า... พราว... อย่ารับนะ ขอร้อง!',
          pauseMs: 450,
          sfx: 'phone_buzz',
        },
        {
          speaker: 'tape',
          mood: 'revelation',
          deliveryNote: 'เสียงแทรกซ่า เหมือนดังออกมาจากลำโพงมือถือแทน',
          text: 'ทำไมคืนนั้น... ถึงทิ้งให้พี่อยู่บนชั้นสี่คนเดียว...',
          spokenText:
            '[whispers] ทำไมคืนนั้น... [pauses] ถึงทิ้งให้พี่อยู่บนชั้นสี่... คนเดียว...',
          pauseMs: 800,
          sfx: 'heartbeat_spike',
        },
      ],
      choices: [
        {
          id: 'confront_truth',
          label: 'เปิดไฟฉายส่องหน้าไนท์ แล้วบังคับให้พูดความจริงทั้งหมด',
        },
        {
          id: 'trust_mint_hide',
          label: 'คว้ามือมิ้นต์ไปหลบหลังตู้เก็บของ รอจนพ้นเที่ยงคืน',
        },
        { id: 'rewind_tape', label: 'กดกรอกลับเทปแล้วอัดเสียงตอบกลับพี่พราว' },
      ],
      ended: false,
      mode: 'demo',
    };
  }

  if (nextBeat === 4) {
    return {
      clockTime: '23:59',
      currentBeat: 4,
      tensionDelta: 18,
      newClues: [
        'เข็มขัดรุ่นและป้ายชื่อชมรมของพี่พราวตกอยู่ใต้เครื่องอัดเสียง',
      ],
      segments: [
        {
          speaker: 'narrator',
          mood: 'tense',
          deliveryNote: 'ช้า ชัด เหมือนนับถอยหลัง',
          text: 'เหลืออีกไม่ถึงหนึ่งนาทีก่อนเที่ยงคืน อากาศในห้องเย็นจัดจนเห็นไอหายใจ ป้ายชื่อชมรมที่เปื้อนฝุ่นร่วงลงมาจากใต้โต๊ะ',
          spokenText:
            'เหลืออีกไม่ถึงหนึ่งนาทีก่อนเที่ยงคืน... [pauses] อากาศในห้องเย็นจัดจนเห็นไอหายใจ ป้ายชื่อชมรมที่เปื้อนฝุ่นร่วงลงมาจากใต้โต๊ะ',
          pauseMs: 550,
          sfx: 'heartbeat_spike',
        },
        {
          speaker: 'knight',
          mood: 'revelation',
          deliveryNote: 'เสียงสั่นเครือเป็นครั้งแรก ยอมจำนน',
          text: 'คืนนั้นไฟไหม้ห้องเก็บของ... ฉันกลัวจนวิ่งลงมาล็อกประตูหนีไฟ ไม่รู้ว่าพี่พราวยังติดอยู่ข้างใน',
          spokenText:
            '[sighs] คืนนั้นไฟไหม้ห้องเก็บของ... [nervous] ฉันกลัวจนวิ่งลงมาล็อกประตูหนีไฟ... ไม่รู้ว่าพี่พราวยังติดอยู่ข้างใน',
          pauseMs: 650,
          sfx: 'none',
        },
        {
          speaker: 'tape',
          mood: 'eerie',
          deliveryNote: 'เสียงกระซิบดังรอบทิศทาง ใกล้เข้ามามาก',
          text: 'เลือกสิ... คืนนี้ใครจะอยู่เป็นเพื่อนพี่...',
          spokenText:
            '[whispers] เลือกสิ... [pauses] คืนนี้... ใครจะอยู่เป็นเพื่อนพี่...',
          pauseMs: 750,
          sfx: 'whisper_sting',
        },
      ],
      choices: [
        {
          id: 'return_badge',
          label: 'หยิบป้ายชื่อวางบนเครื่องเล่นเทป และให้ไนท์เอ่ยคำขอโทษ',
        },
        {
          id: 'run_with_mint',
          label: 'ไม่สนคำสารภาพ พุ่งไปกระชากประตูหนีพร้อมมิ้นต์',
        },
        {
          id: 'play_recorded_voice',
          label: 'กดเล่นเทปย้อนกลับเพื่อฟังข้อความที่ซ่อนอยู่ท้ายม้วน',
        },
      ],
      ended: false,
      mode: 'demo',
    };
  }

  const wantsSecret =
    input.includes('ย้อน') ||
    input.includes('อัดเสียง') ||
    input.includes('ท้ายม้วน') ||
    state.cluesFound.length >= 3;

  const wantsRelease =
    input.includes('ป้าย') ||
    input.includes('ขอโทษ') ||
    input.includes('ความจริง');

  if (wantsSecret && !wantsRelease) {
    return {
      clockTime: '00:00',
      currentBeat: 5,
      tensionDelta: 10,
      segments: [
        {
          speaker: 'narrator',
          mood: 'revelation',
          deliveryNote: 'เสียงนิ่ง เย็นวาบ ทิ้งท้ายให้ขนลุก',
          text: 'ทันทีที่ม้วนเทปหมุนย้อนกลับ เสียงซ่าค่อยๆ จางลง... เหลือเพียงเสียงของคุณเองที่กระซิบอยู่ในเทปม้วนนั้นมาตั้งแต่ต้น',
          spokenText:
            'ทันทีที่ม้วนเทปหมุนย้อนกลับ... เสียงซ่าค่อยๆ จางลง [pauses] เหลือเพียงเสียงของคุณเองที่กระซิบอยู่ในเทปม้วนนั้น... มาตั้งแต่ต้น',
          pauseMs: 850,
          sfx: 'tape_click',
        },
        {
          speaker: 'tape',
          mood: 'whisper',
          deliveryNote: 'แผ่วเบา แทบจะกลืนไปกับเสียงฝน',
          text: 'ยินดีต้อนรับกลับห้องชมรมนะ...',
          spokenText: '[whispers] ยินดีต้อนรับกลับห้องชมรมนะ...',
          pauseMs: 800,
          sfx: 'whisper_sting',
        },
      ],
      choices: [],
      ended: true,
      endingId: 'ending_same_tape',
      endingTitle: 'เทปม้วนเดิม (Secret Ending)',
      endingSummary:
        'คุณค้นพบเบาะแสจนครบและกรอกลับม้วนเทป แต่ความจริงที่น่ากลัวที่สุดคือเสียงของคุณเองถูกบันทึกไว้ในคืนที่เกิดเหตุเมื่อ 3 ปีก่อนแล้ว',
      mode: 'demo',
    };
  }

  if (wantsRelease) {
    return {
      clockTime: '00:00',
      currentBeat: 5,
      tensionDelta: -30,
      segments: [
        {
          speaker: 'knight',
          mood: 'calm',
          deliveryNote: 'เสียงสั่นปนโล่งใจ พูดช้าๆ',
          text: 'พี่พราว... ผมขอโทษ ที่ปล่อยให้พี่อยู่คนเดียวในคืนนั้น',
          spokenText:
            '[sighs] พี่พราว... [pauses] ผมขอโทษ... ที่ปล่อยให้พี่อยู่คนเดียวในคืนนั้น',
          pauseMs: 650,
          sfx: 'none',
        },
        {
          speaker: 'narrator',
          mood: 'calm',
          deliveryNote: 'อบอุ่นขึ้น ผ่อนคลาย ฝนเริ่มซา',
          text: 'เสียงซ่าในเครื่องเล่นเทปขาดหายไป ไฟโถงทางเดินสว่างขึ้นอีกครั้ง พร้อมเสียงกลอนประตูที่คลายออกตรงเวลาเที่ยงคืนพอดี',
          spokenText:
            'เสียงซ่าในเครื่องเล่นเทปขาดหายไป... [pauses] ไฟโถงทางเดินสว่างขึ้นอีกครั้ง พร้อมเสียงกลอนประตูที่คลายออกตรงเวลาเที่ยงคืนพอดี',
          pauseMs: 750,
          sfx: 'door_lock',
        },
      ],
      choices: [],
      ended: true,
      endingId: 'ending_release',
      endingTitle: 'ปลดปล่อย (True Ending)',
      endingSummary:
        'ความจริงที่ถูกปิดบังมานาน 3 ปีได้รับการยอมรับและขอโทษอย่างจริงใจ พี่พราวคลายบ่วงและปล่อยให้พวกคุณออกจากชั้น 4 ได้อย่างปลอดภัย',
      mode: 'demo',
    };
  }

  return {
    clockTime: '00:00',
    currentBeat: 5,
    tensionDelta: 15,
    segments: [
      {
        speaker: 'mint',
        mood: 'eerie',
        deliveryNote: 'เสียงเปลี่ยนจากตื่นตระหนกเป็นนิ่งเรียบ น่าขนลุก',
        text: 'ประตูเปิดไม่ได้หรอก... ก็ฉันบอกแล้วไง ว่าคืนนี้มีคนไม่ได้กลับบ้าน',
        spokenText:
          'ประตูเปิดไม่ได้หรอก... [pauses] ก็ฉันบอกแล้วไง... ว่าคืนนี้มีคนไม่ได้กลับบ้าน',
        pauseMs: 700,
        sfx: 'whisper_sting',
      },
      {
        speaker: 'narrator',
        mood: 'panic',
        deliveryNote: 'ช้า หนักแน่น ปิดฉากด้วยความมืด',
        text: 'แสงไฟฉายส่องผ่านร่างของมิ้นต์กระทบผนังด้านหลัง... แต่บนพื้นกลับไม่มีเงาของเธอเลยแม้แต่นิดเดียว',
        spokenText:
          'แสงไฟฉายส่องผ่านร่างของมิ้นต์กระทบผนังด้านหลัง... [pauses] แต่บนพื้นกลับไม่มีเงาของเธอเลยแม้แต่นิดเดียว',
        pauseMs: 850,
        sfx: 'power_out',
      },
    ],
    choices: [],
    ended: true,
    endingId: 'ending_no_shadow',
    endingTitle: 'คนที่ไม่ได้กลับบ้าน (Dark Twist)',
    endingSummary:
      'คุณเลือกเชื่อคนที่กลัวที่สุดในห้อง โดยไม่รู้เลยว่าเพื่อนที่ยืนจับมือคุณมาตลอดคืน... ไม่เคยมีเงาบนพื้นตั้งแต่แรก',
    mode: 'demo',
  };
}
