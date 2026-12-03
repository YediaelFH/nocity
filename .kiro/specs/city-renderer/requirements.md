# Requirements Document

## Introduction

City Renderer gives Nocity one coherent neighborhood that is worth exploring before the user writes a note. The overview works as a map, and close views reveal the same place at a human scale. Café and apartment knowledge buildings belong to that neighborhood rather than sitting on top of it as a separate visual layer.

This spec covers the zero-note neighborhood, the initial form of both knowledge-building families, the connection from stored and newly saved notes to their buildings, camera clearance, visual review, and performance measurement. It also requires a review-only proof that at least one assembly contract can produce a family-specific architectural change without distorting what a thread means.

Out of scope: user-facing growth, thread actions, walkable interiors, additional knowledge-building families, weather combinations, and full North Star fidelity. The North Star remains an art reference, not an acceptance gate.

## Glossary

- **City_Renderer**: The neighborhood view and its camera and building interactions.
- **Zero_Note_State**: The neighborhood with no knowledge buildings and no sample or placeholder threads.
- **Ambient_Architecture**: Buildings and structures that are part of the place but do not represent threads.
- **Knowledge_Building**: A selectable building representing exactly one placed thread.
- **Reserved_Site**: A place for a knowledge building that already has a coherent role in the neighborhood while unoccupied.
- **Resolved_Lot**: The integer tile coordinate `[x, y]` assigned to a placed thread by `city-model`.
- **Initial_Form**: The complete first architectural form of a café or apartment, without any later growth.
- **Assembly_Contract**: The rules governing how building inputs produce an architectural form while preserving the building's identity and placement.
- **Growth_Proof**: A repeatable comparison of the initial and changed forms of the same building, used for review only.
- **Reference_Laptop**: The Toshiba Portégé R30-C with Intel Core i5-6200U and Intel HD Graphics 520.

## Requirements

### Requirement 1: Make the neighborhood complete at zero notes

**User Story:** As a first-time user, I want an inviting place I can understand and explore before writing, so that opening Nocity does not feel like opening an empty canvas.

#### Acceptance Criteria

1. WHEN the neighborhood opens in the Zero_Note_State, THE City_Renderer SHALL present one composed place without requiring note creation, sample data, or placeholder knowledge buildings.
2. THE City_Renderer SHALL present a legible primary route, a recognizable landmark for orientation, and a visual focal point that gives the route a destination or visual anchor. A single feature may serve both visual roles if each role is evident.
3. THE City_Renderer SHALL connect a secondary route or service space to the primary route and SHALL show how entrances relate to sidewalks and building frontages.
4. WHILE a Reserved_Site is unoccupied, THE City_Renderer SHALL integrate it into the composition and adjacent public space without leaving a conspicuous empty plot or a break in the route.
5. WHEN a Reserved_Site is occupied by a Knowledge_Building, THE City_Renderer SHALL preserve the surrounding routes, landmark, and neighboring entrances and SHALL connect the new entrance to the existing sidewalk and frontage.
6. WHEN the user moves from overview to street or near views, THE City_Renderer SHALL preserve recognizable spatial relationships and show foreground, middle ground, and background across the reviewed views, without relying on one hero angle to conceal an uncomposed street end or scene edge.
7. THE City_Renderer SHALL include a canal and an elevated railway as ambient context of the same place, each readable from the overview and from a close view, without transport simulation, schedules, or ridership.
8. WHEN the opening area is viewed from the overview or from its perimeter, THE City_Renderer SHALL present it as part of a larger city with a believable extension seam, without a visible boundary that reads as the edge of a stage.

### Requirement 2: Distinguish architecture by meaning and interaction

**User Story:** As a user, I want the neighborhood to feel varied and to know which places are my notes, so that the city feels inhabited without making my thoughts look like trophies.

#### Acceptance Criteria

1. THE City_Renderer SHALL show variety within Ambient_Architecture through recognizable differences in form, frontage, or apparent use, not only through recoloring or decoration.
2. WHEN the user selects a Knowledge_Building, THE City_Renderer SHALL give access to its single associated thread through normal interaction and SHALL not substitute another thread, even if their titles match.
3. WHEN the user interacts with Ambient_Architecture or an unoccupied Reserved_Site, THE City_Renderer SHALL not present a thread, imply one exists, or offer the interaction that opens one.
4. WHILE the neighborhood is shown in neutral or warm light, THE City_Renderer SHALL distinguish Knowledge_Buildings through their thread meaning and available interaction, not through an increase in size, brightness, or ornament solely because they represent threads.
5. WHERE a Knowledge_Building displays a thread sign, THE City_Renderer SHALL display only the thread title there, never the note body.
6. THE City_Renderer SHALL keep ambient lighting and decoration independent of note activity and SHALL not reuse any displayed thread-state cue as ambient decoration.
7. WHEN stored notes contain a start entry for a thread, THE City_Renderer SHALL show exactly one Knowledge_Building for that thread at its resolved lot.
8. WHEN a new note is successfully saved through Thought Capture, THE City_Renderer SHALL show its Knowledge_Building without a reload and SHALL NOT move or replace existing buildings.

### Requirement 3: Give café and apartment complete initial forms

**User Story:** As a user, I want a new note's building to look like a real place from the start, so that its first appearance does not feel unfinished.

#### Acceptance Criteria

1. WHEN a café or apartment is shown in its Initial_Form, THE City_Renderer SHALL make both its silhouette and apparent use distinguishable from the other family's without relying on a label, note state, or lighting alone.
2. WHEN either Initial_Form is viewed from the front, side, rear, or above, THE City_Renderer SHALL show coherent massing, façades, and roof. The sides and rear SHALL make architectural sense without needing the same treatment as the front.
3. WHEN the café is viewed obliquely at close range through its prominent frontage opening, THE City_Renderer SHALL show a shallow interior with discernible depth behind the opening rather than a flat façade image.
4. WHEN the same building inputs and placement are rendered again, THE City_Renderer SHALL reproduce the same family, Initial_Form, position, facing, and entrance location.
5. WHEN either Initial_Form is seen from its sidewalk approach, THE City_Renderer SHALL make its main entrance recognizable as the way into the building.

### Requirement 4: Demonstrate family-specific assembly without changing thread meaning

**User Story:** As a user, I want a building to be able to develop in a way that fits the place, so that its architecture can change without misrepresenting my thinking.

#### Acceptance Criteria

1. WHEN contract feasibility is reviewed, THE Growth_Proof SHALL show at least one café or apartment changing from its Initial_Form to a visibly developed form through the same Assembly_Contract, without replacing the output with a separately staged model. The change SHALL read as architecture appropriate to the demonstrated family, not as generic scaling or a literal entry counter.
2. WHEN the Growth_Proof changes the architectural form, THE Assembly_Contract SHALL preserve the building's thread identity, family, position, facing, and main entrance. The changed form SHALL not displace neighbors or landmarks or obstruct existing routes.
3. WHILE the Growth_Proof varies only the architectural input, THE Growth_Proof SHALL leave thread history, reopen events, and explicit explanation status unchanged and SHALL not imply a change in those states or in the importance of the thread.
4. WHEN the same proof inputs are repeated, THE Assembly_Contract SHALL reproduce both forms and their preserved anchors. The proof SHALL not require a user-facing growth control or a change to stored notes.

### Requirement 5: Keep the camera outside buildings

**User Story:** As a user, I want to explore the neighborhood and approach a building without passing through walls or roofs, so that the place remains readable while I move.

#### Acceptance Criteria

1. WHILE the user orbits, pans, zooms, or uses fly-to, THE City_Renderer SHALL keep the camera outside the protected building volumes of ambient and knowledge architecture and prevent near-plane clipping through walls or roofs, throughout the motion and not just at its endpoints.
2. IF a requested movement or fly-to destination would penetrate a target building or its neighbor, THEN THE City_Renderer SHALL keep a usable exterior view and allow the user to continue exploring.
3. WHEN the camera clearance is reviewed, THE City_Renderer SHALL demonstrate normal movement and obstructed cases, including close orbit beside a neighbor, zoom toward a façade, pan toward a wall, and a fly-to whose direct path crosses a building.

### Requirement 6: Review the place in the browser at four visual gates

**User Story:** As the product owner, I want to review the space before details hide composition or feasibility problems, so that a good-looking screenshot cannot substitute for a convincing place.

#### Acceptance Criteria

1. WHEN the blockout is reviewed, THE City_Renderer SHALL provide browser evidence that the Zero_Note_State reads as a coherent place, including routes, orientation, frontage, reserved sites, and depth, before relying on final assets or lighting.
2. WHEN contract feasibility is reviewed, THE Growth_Proof SHALL provide comparable in-context views of the initial and changed forms and evidence of the invariants in Requirement 4.
3. WHEN architecture and materials are reviewed, THE City_Renderer SHALL show both Initial_Forms in the neighborhood, with enough angles to assess their silhouettes, surfaces, entrances, roofs, and the café's interior depth.
4. WHEN the complete environment is reviewed, THE City_Renderer SHALL provide reproducible Playwright screenshots of the same neighborhood in the Zero_Note_State and with both Initial_Forms present, under neutral and warm light. The shot set SHALL cover overview and street views in both states and front, side, rear, roof, and near views of both families in the occupied state, including the oblique café close-up. The Zero_Note_State shots SHALL include a Reserved_Site in context so that it can be reviewed as part of the neighborhood rather than as an empty plot.
5. WHEN the complete environment is reviewed in the browser, THE City_Renderer SHALL let the owner follow the route from the overview into close views and inspect camera movement and building interaction, not just still images.
6. WHEN each of the four reviews is held, THE review record SHALL identify the evidence and the owner's decision. A build, geometry check, or screenshot set alone SHALL not constitute visual approval.

### Requirement 7: Measure the completed neighborhood on the reference laptop

**User Story:** As a user on an older laptop, I want performance checked on the neighborhood I actually explore, so that a visually convincing review does not hide sluggish movement.

#### Acceptance Criteria

1. WHEN the complete environment is measured on the Reference_Laptop, THE performance report SHALL use the release build and cover the Zero_Note_State and the same neighborhood with both Initial_Forms present. It SHALL record the browser, graphics backend, viewport, device pixel ratio, lighting, and run conditions so that the measurements can be repeated.
2. WHEN each scene state is measured, THE performance report SHALL record time from navigation to the first rendered neighborhood frame and, during a repeatable camera path, median and p95 presented frame times with vsync on and the hitch count (frames over 50 ms). The motion SHALL cover orbit, pan, zoom, and fly-to where a knowledge target is present.
3. THE performance report SHALL compare the measured frame times with the legacy High reference of 16.7 ms median and 20 ms p95, identify gaps, and distinguish the old benchmark scene from the new one. The legacy values are comparison points, not pass/fail thresholds for this spec.
4. IF WebGPU is unavailable, THEN THE City_Renderer SHALL render the same neighborhood and preserve the same building meanings through WebGL 2 fallback. A separate fallback performance target is not required.
5. WHEN the review camera path is measured under criteria 7.1 and 7.2, THE City_Renderer SHALL meet the usability floor of at most 33.3 ms median and 50 ms p95 presented frame time unless the owner accepts a miss based on the recorded evidence. IF either threshold is missed, THEN THE performance report SHALL record the miss and the owner's evidence-based decision. A miss SHALL NOT automatically fail the build.
