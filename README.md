# Lis The Game ♥

Jogo de plataforma 2D parkour & **speedrun** por fases, para **Web (navegador)** e **Android (PWA + APK nativo via Capacitor)**.

Escolha jogar como **Jho** ou **Lis** (com skins de cabelo **Original**, **Roxo** ou **Mechas Douradas**), domine o **Pulo Duplo**, **Wall Jump** e **Dash**, atravesse 6 fases com cenários únicos e chegue ao final para **dar um beijo** no seu par!

## Jogar Online & Localmente

- **Localmente**: abra `index.html` no navegador ou rode:
  ```bash
  python3 -m http.server 8000
  ```
- **GitHub Pages**: `https://jhosefbeirigo.github.io/Lis-The-Game/` (disponível se o repositório estiver público com Pages ativado).

## Versão Android (APK Nativo & PWA)

1. **Baixar o APK pronto (mais rápido)**:
   - Acesse a aba **Actions** no repositório GitHub → workflow **Build Android APK** → baixe o artefato **`Lis-The-Game-Android-APK`** (`Lis-The-Game-Android.apk`) e instale no Android.
2. **Compilar APK localmente (requer Node 20 + Java 17 + Android SDK + Python 3 + Pillow)**:
   ```bash
   npm install
   npm run android:init
   npm run android:apk
   ```

## Trilha Sonora (16-bit Instrumental no Menu + Original no Gameplay)

- **Menu**: toca automaticamente a versão **16-bit instrumental (sem voz)** (`Musicas/16bit/`) das 9 músicas do projeto.
- **Gameplay**: toca a **música na íntegra** (`Musicas/`), ou a versão **16-bit instrumental** se você ativar o botão **🎮 Jogo: 16-bit** no menu ou na pausa.
- Para adicionar novas músicas em `Musicas/` e gerar suas versões 16-bit instrumentais automaticamente:
  ```bash
  python3 tools/generate_16bit_music.py
  ```

## Fases & Progressão

- **Fase 0 — Tutorial: Primeiros Passos** (*Jardim do Entardecer*): ensina Pulo Duplo, Dash, Wall Jump, Molas e Blocos Quebradiços com placas no cenário.
- **Fase 1 — Jardim das Alturas** (*Parque* — Fácil): reforço das mecânicas.
- **Fase 2 — Telhados do Entardecer** (*Em cima de prédios* — Médio): parkour sobre prédios e torres.
- **Fase 3 — Arranha-Céus Neon** (*Em cima de prédios à noite* — Difícil): vãos largos, torres altas e drones.
- **Fase 4 — Castelo Violeta** (*Castelo Gótico* — Muito Difícil): muralhas estreitas e serras rápidas.
- **Fase 5 — Torre das Estrelas** (*Observatório sob Aurora* — Extremo): maratona final de parkour.

## Controles

| Ação | Teclado | Android / Touch |
| --- | --- | --- |
| Mover | `←` `→` ou `A` `D` | D-pad deslizável à esquerda (`◀` `▶`) |
| Pular / Pulo Duplo / Wall Jump | `Espaço`, `W`, `↑` ou `Z` | Botão `▲` à direita |
| Dash (rastro preto pro Jho / roxo pra Lis) | `Shift`, `X`, `J` ou `L` | Botão `⚡` ao lado do Pulo |
| Reinício instantâneo | `R` | Botão `↺` no topo direito |
| Pausar / Trocar música / 16-bit | `Esc` ou `P` | Botão `❚❚` no topo direito |
| Ligar / desligar som | `M` | Botão de som no menu |

## Testes Automatizados

```bash
node tests/game.test.mjs
```
