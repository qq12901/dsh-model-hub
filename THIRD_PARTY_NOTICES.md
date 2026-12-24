# DSH Model Hub 1.0.0 — third-party notices and UI reference provenance

This notice applies to the 1.0.0 package. The project uses the following pinned public source only as a visual and interaction reference; it does not ship or execute the upstream backend.

## WorkBuddy2API Hub web UI reference

- Upstream project: [xiongmaoyan12/workbuddy2api-hub](https://github.com/xiongmaoyan12/workbuddy2api-hub)
- Pinned revision: `b66260c34e35c4c2c81104481b2d78d7d32a96ad`
- License: MIT; the complete upstream `LICENSE` text is reproduced below.
- Retrieval: HTTPS from the pinned revision's raw GitHub paths. These files are static reference material only; no downloaded code was executed and no upstream backend was connected.

### Verified static files

Values below are Git blob SHA-1 values (`SHA1("blob " + byteLength + NUL + bytes)`), checked against both the pinned Git tree metadata and locally fetched bytes.

| Local reference | Pinned upstream path | Git blob SHA-1 |
| --- | --- | --- |
| `wb3-reference/dashboard.html` | `dashboard.html` | `cb6bd13a3b113a8e89ded9192cef818273d46a73` |
| `wb3-reference/hub.html` | `hub.html` | `6f4059aad4890182acea545c26c480e268a9dbd4` |
| `wb3-reference/ops.html` | `ops.html` | `4211e52972ea4107f1db9d9ecd85dbfb5b7805ba` |
| `wb3-reference/LICENSE` | `LICENSE` | `e8a9ddcfd7aa3a16823219c871e2c86786ced226` |

### Public-source evidence for page and login structure

- At pinned `wb_proxy.py` lines 22750–22759, `/` serves `HUB_HTML` (the `hub.html` page) when it exists; `/hub` also serves that file. `/legacy`, `/dashboard`, and `/ui` serve the dashboard page, while `/ops` serves `ops.html`.
  - [Pinned route source](https://github.com/xiongmaoyan12/workbuddy2api-hub/blob/b66260c34e35c4c2c81104481b2d78d7d32a96ad/wb_proxy.py#L22750-L22759)
- The actual root page's panel-password gate markup is `#panelGate` in `hub.html` lines 2950–2963. On boot, it checks `/panel/status` and shows the gate when the response is unauthenticated (lines 3209–3215); submit posts the entered password to `/panel/login`, stores the returned panel token in session storage, hides the gate, and refreshes the UI (lines 3218–3237).
  - [Pinned hub login template](https://github.com/xiongmaoyan12/workbuddy2api-hub/blob/b66260c34e35c4c2c81104481b2d78d7d32a96ad/hub.html#L2950-L2963)
  - [Pinned hub login flow](https://github.com/xiongmaoyan12/workbuddy2api-hub/blob/b66260c34e35c4c2c81104481b2d78d7d32a96ad/hub.html#L3206-L3237)
- `dashboard.html` also has a legacy panel gate (`#panelGate`, lines 6417–6435) and login handler (17236–17252), but it is not the page served at `/` at this revision.
- There is no separate `index.html` or required CSS/assets file for these pages at this revision; the three HTML documents are self-contained page references.

### Reuse and adaptation boundary

Use the pinned HTML only as a visual and interaction-pattern reference for matching the requested UI (page hierarchy, navigation, layout, typography, colors, component treatment, and wording where appropriate). Any new UI should be adapted to this project's own routes, data model, and authentication contract; do not copy or wire in the upstream server/backend, account or credential handling, operational scripts, or unrelated third-party implementation. Keep this notice and the full license with any distribution containing copied or substantial portions of upstream material. Treat the pages as reference input, not as an executable dependency.

## Upstream MIT License (verbatim)

MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
