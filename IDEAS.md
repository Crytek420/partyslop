# Game ideas for PARTY SLOP

Collected ideas for future games, all built on the same setup: the TV shows the scene, phones are
the controllers. Effort: 🟢 small (reuses existing parts) · 🟡 medium · 🔴 large.

## Already built

Lügenbaron, Preisfieber (price guessing), Kartenraten (map guessing, the "Wo liegt das?" idea),
Kritzeln (draw & guess), Wortverbot (taboo words in teams) and Dummkopf (Durak card game).
Platform: teams, audience mode, drawing pad, text input with profanity filter + censoring,
card game layer (incl. cheating), VIP remote control from the phone.

## Top picks (best fun-to-effort ratio)

### 1. Kritzelkrieg – drawing & voting 🟡
Everyone gets a silly prompt on their phone ("Ein Hamster beim Steuerberater") and draws it on a
small pixel canvas (e.g. 32×32 with a 16-color palette, which keeps the pixel style and makes
drawings small). The TV shows all drawings; players vote with ❤️ (not for their own).
- Achievements: **Liked By All** (every other player liked your drawing), *Picasso* (most likes
  overall), *Strichmännchen-Profi*.
- Builds on the drawing pad of Kritzeln (`public/js/common/draw.js`).
- Bonus: drawings are saved, and the best ones show up in a gallery in the lobby.

### 2. Mehr oder Weniger – higher/lower duel 🟢
Two things side by side on the TV ("Einwohner von Bielefeld" vs. "Kühe in Bayern"). Phones get
two big buttons. Fast rounds, a streak bonus, music speeding up like in the Schätzomat.
- Reuses the numeric question pool, chiptune tension track and avatar poses.

### 3. Wer würde eher…? – vote on your friends 🟢
"Wer würde eher bei Rot über die Ampel gehen?" Everyone votes for a player (faces as buttons) and
predicts what the majority will pick. Points for matching the majority. The TV reveals the votes
with avatar faces piling up.
- Very little logic; the avatars carry the fun. Custom prompt files like the questions.

## More ideas

| Game | Mechanics | Effort |
|------|-----------|--------|
| **Stadt-Land-Fluss** | Random letter, categories typed on the phone; players vote on dubious answers; duplicate answers give fewer points | 🟡 |
| **Wer ist das?** | A photo from the `/avatars` NAS gallery (or profile pictures) is revealed from 4×4 pixels upward; whoever guesses first wins | 🟢 |
| **Zeitstrahl** | Sort 4–5 events/inventions chronologically by drag & drop on the phone; partial points | 🟡 |
| **Emoji-Kino** | Guess the movie/song/proverb from an emoji sequence (pixel emojis!); multiple choice or free text | 🟢 |
| **Punchline** | Prompt with a gap, everyone writes the funniest answer, head-to-head voting | 🟡 |
| **Schnellster Finger** | Reaction-time duels: tap when the screen turns green; false starts are punished; tournament bracket on the TV | 🟢 |
| **Pixel-Rennen** | Tap/shake to move your avatar in a race on the TV (good use case for PixiJS) | 🔴 |
| **Agent unter uns** | Everyone except one player sees the secret place; ask questions out loud and vote out the spy | 🟡 |
| **Ein Wort** | Cooperative: one player guesses, everyone else submits one hint word, identical hints cancel out | 🟡 |
| **Avatar-Remix** | Draw a mustache/hat onto another player's pixel face; results become optional profile "skins" | 🟡 |

## Platform features that would help all games

- **Season stats**: a leaderboard over all game nights, "Spieler des Monats".
