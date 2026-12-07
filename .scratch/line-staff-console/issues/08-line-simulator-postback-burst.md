# 08: line-sim รองรับ postback, burst และ stub ขาออก

**What to build:** นักพัฒนาจำลองคำสั่ง postback ทุก action และข้อความติดกันภายใน 10 วินาทีได้ในเครื่อง โดยดักข้อความที่บอทจะส่งออกเพื่อตรวจ payload ได้ โดยไม่ต้องใช้ LINE จริงหรือแตะ console

**Blocked by:** 06 — ผูก LINE กับบัญชี Staff, 07 — คำสั่ง `รายการออเดอร์`

**Status:** ready-for-agent

- [ ] line-sim ส่ง postback พร้อม data ได้ และ handler ทำงานเหมือน event จริง
- [ ] จำลอง burst หลายข้อความในหน้าต่าง 10 วินาที และเห็นผลว่าบอทตอบครั้งเดียว
- [ ] ตั้ง base URL ของ LINE API ไปที่ stub ในเครื่องได้ และ stub แสดง/ตรวจ body ที่จะส่ง
- [ ] มีโหมดยืนยันว่าไม่มีการเรียก push
- [ ] เอกสาร local simulation อัปเดตวิธีใช้ครบ
