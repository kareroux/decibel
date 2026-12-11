# 디프 기말 rubric: Track C (제품 + 서비스)

Transcribed 2026-12-10 from Bori's photos of **디자인 프로토타이핑 기말고사 평가기준표**
(고려대학교 디자인조형학부 26-02) and the Track C summary slide. Everything here is `(confirmed)` from those
images. Use it while building, and tick it line by line in the final check.

**Copies:** `RUBRIC.md` in the GitHub repo kareroux/dpfinal, and `RUBRIC_dpfinal.md` in the shared Drive folder 자료.
If you change one, change the others.

- **Team:** Bori + 세민 (both get the same score).
- **Due:** Tue 2026-12-15.
- **Repo:** kareroux/dpfinal. **Site:** https://kareroux.github.io/dpfinal/ (`/info`, `/demo`).

Each □ is worth 1 point unless a row says otherwise. The `→` after an item says where it lives on our site.

---

## Scoring

- **Score range:** 10–40, including 10 base points (5 per section).
- **Bonus:** +2 for submitting the **IF student award entry screen** with the project. Maximum 42.
- **AI slop:** −1 per item, taken off the total.
  - **What counts as slop:** an AI-generated default left in, unrelated to the concept.
  - **Repeats:** the same type repeated on the same screen or part counts once.
- **Grading method:** checklists, counts, or count bands.
- **Demos:** run live, 3 tries, graded on how many succeed.
- **Concept:** stated on the presentation page (main intro text) as **3 explicit keywords**. Section 2 is judged against those keywords.

## Deliverables

1. **발표자료 page = 제품/서비스 소개 웹사이트.** It doubles as the DOT exhibition panel.
   - Responsive.
   - Includes a **mobile QR**.
   - **Intent concept** in the form "~~하는 ~~".
   - **Keywords 1/2/3**, plus which element each keyword became.
   - Details and design elements per keyword.
   - The software that connects to the hardware:
     - main UI
     - design theme
     - design system elements
     - features 1/2/3 derived from the keywords
2. **HW demo:** the finished hardware, demonstrated live.
3. **SW demo:** the product website **+ the hardware control software** (2 tabs).

**DOT display:**
- The presentation page runs on our own laptop over HDMI to a monitor, not a printed panel.
- The control program's **QR** sits beside it.
- Each team demos at its own spot, about 5 minutes.

**What counts as the plan:** everything in the concept explanation (renders, inspiration photos, moodboard, the implementation described as "this is how it works"). 계획 대비 변경점 is measured against this.

## Section 1: 계획 대비 구현 (20)

| 항목 | 점 | 체크 | 근거 |
|---|---|---|---|
| 기본점수 | 5 | given for Track C | |
| **하드웨어 제작** | 4 | □ housing hides main parts (except where they are design elements) → lamp<br>□ ≥1 fastening/joint method used → lamp + `/info#hardware`<br>□ **≥5 concept images** on the page → `/info#concept-images`<br>□ ideation vs real ≥80% similar → `/info#ideation` | HW demo, page |
| **보드 인터랙션과 통신** | 5 | □ sensor input → lighting reacts (≥1 of 3 tries)<br>□ sensor value shown in UI<br>**UI → hardware control, 3 tries: ≥1 success = 3 / 0 = 0** | HW + SW demo |
| **툴 활용과 배포** | 3 | □ **≥2 class tools** used<br>□ runs from deploy URL or QR<br>□ GitHub repo link shown → `/info#build` | SW demo, page |
| **발표와 시연** | 3 | □ DOT display set up (monitor + QR)<br>□ **계획 대비 변경점** explained → `/info#changes`<br>□ demo completed (restart allowed) | page, HW demo |

## Section 2: 디자인 일관성 (20)

| 항목 | 점 | 체크 | 근거 |
|---|---|---|---|
| 기본점수 | 5 | given for Track C | |
| **컨셉 일관성** | 3 | Of the 3 keywords on the page, how many show in the result: **≥2 = 3 / 1 = 2 / 0 = 0** | everything |
| **하드웨어 디자인** | 3 | Elements laid out on the page: □ Mood □ Shape □ Detail □ CMF. **≥2 = 3 / 1 = 2** → `/info#design` | HW demo |
| **디자인 시스템** | 3 | □ **token doc** shown (colour, type, spacing) → `/info#system`<br>□ ≤3 uses of colours/fonts outside the tokens<br>□ website and control software use **the same system** | site, SW demo |
| **HW-SW 연계성** | 4 | Boxes met:<br>□ lamp colour = UI main colour family<br>□ lighting state change shown in UI<br>□ lamp movement ↔ UI motion<br>□ hardware form motif used in UI graphics<br>□ product name and feature names identical on HW and screen<br>□ link-design intent explained in the presentation<br>**3+ = 4 / 2 = 3 / 1 = 2** → `/info#link` | HW + SW demo |
| **제품 소개 웹사이트** | 2 | □ deploy URL opens | site |

## 수업 내용 확인 자료 (what the grader looks for as proof)

| Class content | Proof to show → where |
|---|---|
| 구조, 체결 방법, 조인트, 공구 활용 | photos of fastening/joint details + the method named → `/info#hardware` |
| AI 아이데이션 | AI ideation images (renders) next to the real object → `/info#ideation` |
| Arduino, ESP32 연결과 인터랙션 | circuit photo or diagram → `/info#hardware` |
| GitHub, GitHub Pages, Supabase, Python, Unity, etc. | tools named, repo link, deploy URL or QR → `/info#build` |
| Figma, Figma Make 디자인 시스템 | design system doc (tokens, components) + screens using it → `/info#system` |
| 통합: 컨셉 재정의 | concept board showing hardware and software together → `/info#concept` |

## Bori's own summary slide (Track C)

These are the items she lists for the final, and they match the official slide:

- 중간고사 내용
- 발전계획
- 컨셉
- **Hardware = Track A:** add housing (breadboard and Arduino all hidden). The profile can stay visible. Finished interactive lamp.
- **Software = Track B:** web or script program using **≥2 things taught after the midterm**.
- One unified design system; no AI slop.
- **Responsive UI that reacts to sensors:** real-time serial communication (web: runs on a phone via QR), plus a concept page.
- **"제품도 있고 서비스도 있고, 2인이 나눠 할 분량이 돼야 됨"** (there has to be a product and a service, enough work for two people to split).

## Final check (run before 12/15)

- [ ] Every □ above ticked, with the evidence open.
- [ ] Count off-system colours and fonts on both pages (≤3).
- [ ] Hunt for AI slop on every screen: default gradients, stock icons, filler copy, unexplained emoji, placeholder text.
- [ ] Every `[TBD]` placeholder in `/info` filled or removed.
- [ ] 3 control tries from the phone through the QR, on the real lamps.
- [ ] Deploy URL and QR tested on a phone that isn't on the laptop's network.
- [ ] Student award screenshot added (+2).
