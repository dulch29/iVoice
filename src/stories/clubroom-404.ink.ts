/**
 * Deterministic Ink narrative skeleton for "ห้องชมรมชั้น 4 หลังเที่ยงคืน".
 * Controls canon facts, clock progression, clues, and convergent endings so
 * the AI Screenwriter never hallucinates contradictory plot events.
 */
export const CLUBROOM_404_INK_SOURCE = `
VAR tension = 25
VAR trust_mint = 50
VAR trust_knight = 50
VAR clues_count = 0
VAR beat = 1
VAR clock = "23:45"
VAR checked_knight = false
VAR searched_desk = false
VAR rewound_tape = false
VAR ending_id = ""

-> beat1_opening

=== beat1_opening ===
~ beat = 1
~ clock = "23:45"
# beat:1
# clock:23:45
# canon:23:45 น. ประตูห้องชมรมชั้น 4 ล็อกจากด้านในเอง เครื่องอัดเสียงเก่าหมุนเองทั้งที่ไม่ได้เสียบปลั๊ก เสียงพี่พราวกระซิบว่าคืนนี้มีคนในห้องที่ไม่ได้กลับบ้านตั้งแต่สามปีก่อน ไนท์ห้ามไม่ให้แตะเครื่อง
+ [เดินไปลองบิดลูกบิดประตูดูว่าล็อกจริงไหม]
    ~ tension = tension + 12
    ~ trust_mint = trust_mint + 5
    -> beat2_footsteps
+ [เอื้อมมือไปกดหยุดเครื่องอัดเสียงบนโต๊ะ]
    ~ tension = tension + 15
    ~ trust_mint = trust_mint + 5
    -> beat2_footsteps
+ [หันไปถามไนท์ตรงๆ ว่าทำไมรู้จักเสียงในเทป]
    ~ checked_knight = true
    ~ tension = tension + 18
    ~ trust_knight = trust_knight - 15
    ~ trust_mint = trust_mint + 5
    -> beat2_footsteps

=== beat2_footsteps ===
~ beat = 2
~ clock = "23:50"
~ clues_count = clues_count + 1
# beat:2
# clock:23:50
{ checked_knight:
    # clue:ไนท์รู้รหัสห้องเก็บเทปและเคยแอบขึ้นมาซ่อมเครื่องอัดเสียง ทั้งที่อ้างว่าไม่เคยกลับมาห้องนี้อีกเลยตั้งแต่สามปีก่อน
    # canon:23:50 น. เสียงฝีเท้าเปียกน้ำเดินหยุดหน้าประตูและเคาะกระจกสามครั้ง ไนท์หลุดปากว่าเคยขึ้นมาซ่อมเครื่องเล่นเทปเมื่อเดือนก่อนทั้งที่อ้างว่าไม่เคยกลับมาห้องนี้เลยตั้งแต่สามปีก่อน
- else:
    # clue:กลอนประตูถูกล็อกจากด้านในและไม่มีรอยงัดแงะ
    # canon:23:50 น. เสียงฝีเท้าเปียกน้ำเดินหยุดหน้าประตูและเคาะกระจกสามครั้ง กลอนประตูไม่มีรอยงัดแงะเหมือนมีคนล็อกจากข้างใน ไนท์สั่งให้ทุกคนเงียบ
}
+ [จี้ถามไนท์ว่าทำไมถึงรู้จักเสียงพี่พราวดีขนาดนี้]
    ~ checked_knight = true
    ~ tension = tension + 18
    ~ trust_knight = trust_knight - 10
    -> beat3_blackout
+ [แอบค้นลิ้นชักโต๊ะประธานชมรมหาหลักฐาน]
    ~ searched_desk = true
    ~ tension = tension + 20
    ~ trust_knight = trust_knight - 10
    -> beat3_blackout
+ [ลองหยิบมือถือโทรหา รปภ. ชั้นล่าง]
    ~ tension = tension + 16
    ~ trust_mint = trust_mint - 5
    -> beat3_blackout

=== beat3_blackout ===
~ beat = 3
~ clock = "23:55"
~ clues_count = clues_count + 1
# beat:3
# clock:23:55
{ searched_desk || checked_knight:
    # clue:สมุดบันทึกชมรมหน้าสุดท้ายถูกฉีกและมีชื่อไนท์อยู่ในเหตุการณ์ปี 2566
    # canon:23:55 น. หลอดไฟนีออนดับสนิททั้งชั้น หน้าจอมือถือสั่นขึ้นสายเข้าชื่อ "พราว" พร้อมเสียงจากลำโพงถามว่าทำไมคืนนั้นถึงทิ้งพี่ไว้คนเดียวบนชั้นสี่
- else:
    # clue:เบอร์ที่โทรเข้าถูกยกเลิกการใช้งานไปตั้งแต่เมื่อ 3 ปีก่อน
    # canon:23:55 น. หลอดไฟนีออนดับสนิททั้งชั้น หน้าจอมือถือสั่นขึ้นสายเข้าจากเบอร์ที่ถูกปิดไปแล้ว 3 ปี เสียงพี่พราวดังลอดลำโพงถามว่าทำไมคืนนั้นถึงทิ้งพี่ไว้คนเดียว
}
+ [เปิดไฟฉายส่องหน้าไนท์ แล้วบังคับให้พูดความจริงทั้งหมด]
    ~ checked_knight = true
    ~ tension = tension + 15
    -> beat4_confrontation
+ [คว้ามือมิ้นต์ไปหลบหลังตู้เก็บของ รอจนพ้นเที่ยงคืน]
    ~ trust_mint = trust_mint + 10
    ~ tension = tension + 18
    -> beat4_confrontation
+ [กดกรอกลับเทปแล้วอัดเสียงตอบกลับพี่พราว]
    ~ rewound_tape = true
    ~ tension = tension + 14
    -> beat4_confrontation

=== beat4_confrontation ===
~ beat = 4
~ clock = "23:59"
~ clues_count = clues_count + 1
# beat:4
# clock:23:59
# clue:ป้ายชื่อชมรมที่เปื้อนเขม่าไฟของพี่พราวตกอยู่ใต้เครื่องอัดเสียง
# canon:23:59 น. เหลืออีกไม่ถึงหนึ่งนาทีก่อนเที่ยงคืน ป้ายชื่อชมรมเปื้อนเขม่าของพี่พราวร่วงลงมาจากใต้โต๊ะ ไนท์ยอมรับว่าคืนนั้นเกิดไฟไหม้ห้องเก็บของแล้วเขาวิ่งหนีลงมาล็อกประตูหนีไฟโดยไม่รู้ว่าพี่พราวยังติดอยู่ข้างใน
+ [หยิบป้ายชื่อวางบนเครื่องเล่นเทป และให้ไนท์เอ่ยคำขอโทษ]
    -> ending_release
+ [ไม่สนคำสารภาพ พุ่งไปกระชากประตูหนีพร้อมมิ้นต์]
    -> ending_no_shadow
+ [กดเล่นเทปย้อนกลับเพื่อฟังข้อความที่ซ่อนอยู่ท้ายม้วน]
    ~ rewound_tape = true
    -> ending_same_tape

=== ending_release ===
~ beat = 5
~ clock = "00:00"
~ tension = 15
~ ending_id = "ending_release"
# beat:5
# clock:00:00
# ending_id:ending_release
# ending_title:ปลดปล่อย (True Ending)
# ending_summary:ความจริงที่ถูกปิดบังมานาน 3 ปีได้รับการยอมรับและขอโทษอย่างจริงใจ พี่พราวคลายบ่วงและปล่อยให้พวกคุณออกจากชั้น 4 ได้อย่างปลอดภัย
# canon:00:00 น. ไนท์เอ่ยคำขอโทษพี่พราวอย่างจริงใจ เสียงซ่าในเครื่องเล่นเทปเงียบลง ไฟโถงทางเดินสว่างขึ้น และกลอนประตูคลายออกตรงเวลาเที่ยงคืน
-> END

=== ending_no_shadow ===
~ beat = 5
~ clock = "00:00"
~ tension = 95
~ ending_id = "ending_no_shadow"
# beat:5
# clock:00:00
# ending_id:ending_no_shadow
# ending_title:คนที่ไม่ได้กลับบ้าน (Dark Twist)
# ending_summary:คุณเลือกเชื่อคนที่กลัวที่สุดในห้อง โดยไม่รู้เลยว่าเพื่อนที่ยืนจับมือคุณมาตลอดคืน... ไม่เคยมีเงาบนพื้นตั้งแต่แรก
# canon:00:00 น. คุณพุ่งไปที่ประตูพร้อมมิ้นต์ แต่มิ้นต์กลับหัวเราะเสียงเรียบว่าประตูเปิดไม่ได้หรอก แสงไฟฉายส่องผ่านร่างมิ้นต์แต่บนพื้นกลับไม่มีเงาของเธอเลย
-> END

=== ending_same_tape ===
~ beat = 5
~ clock = "00:00"
~ tension = 90
~ ending_id = "ending_same_tape"
# beat:5
# clock:00:00
# ending_id:ending_same_tape
# ending_title:เทปม้วนเดิม (Secret Ending)
# ending_summary:คุณค้นพบเบาะแสจนครบและกรอกลับม้วนเทป แต่ความจริงที่น่ากลัวที่สุดคือเสียงของคุณเองถูกบันทึกไว้ในคืนที่เกิดเหตุเมื่อ 3 ปีก่อนแล้ว
# canon:00:00 น. ม้วนเทปหมุนย้อนกลับจนเสียงซ่าจางลง เหลือเพียงเสียงของคุณเองที่กระซิบอยู่ในเทปม้วนนั้นมาตั้งแต่สามปีก่อน ก่อนที่พี่พราวจะพูดว่ายินดีต้อนรับกลับห้องชมรม
-> END
`;
