# Lis The Game ♥

Jogo de plataforma 2D por fases focado em **speedrun** e jogabilidade responsiva, para **Web (navegador)** e **Android (PWA + APK nativo via Capacitor)**.

Escolha jogar como **Jho** ou **Lis**, atravesse os obstáculos o mais rápido possível e chegue ao final de cada fase para **dar um beijo** no seu par!

## Jogar Online (Web & Celular)

- **GitHub Pages**: `https://jhosefbeirigo.github.io/Lis-The-Game/`
- **Localmente**: abra `index.html` no navegador ou rode:
  ```bash
  python3 -m http.server 8000
  ```

## Versão Android (APK Nativo & PWA)

1. **Baixar o APK pronto (mais rápido)**:
   - Acesse a aba **Actions** no repositório GitHub → workflow **Build Android APK** → baixe o artefato **`Lis-The-Game-Android-APK`** (`Lis-The-Game-Android.apk`) e instale no Android.
2. **Instalar como PWA pelo navegador Android**:
   - Abra o link do GitHub Pages no Chrome do Android → menu `⋮` → **Adicionar à tela inicial / Instalar aplicativo**.
3. **Compilar APK localmente (requer Node 20 + Java 17 + Android SDK)**:
   ```bash
   npm install
   npm run android:init
   npm run android:apk
   ```

## Trilha Sonora (8 bits no Menu + Original no Gameplay)

- **Menu**: toca automaticamente a versão **8 bits retrô** (`Musicas/8bit/`) das 9 músicas do projeto.
- **Gameplay**: transiciona suavemente para a **música na íntegra** (`Musicas/`) sincronizada no mesmo ponto.
- Para adicionar novas músicas em `Musicas/` e gerar suas versões 8 bits automaticamente:
  ```bash
  python3 tools/generate_8bit_music.py
  ```

## Controles

| Ação | Teclado | Android / Touch |
| --- | --- | --- |
| Mover | `←` `→` ou `A` `D` | D-pad deslizável à esquerda (`◀` `▶`) |
| Pular (altura variável) | `Espaço`, `W`, `↑` ou `Z` | Botão `▲` à direita (multi-touch independente) |
| Reinício instantâneo | `R` | Botão `↺` no topo direito |
| Pausar / Trocar música | `Esc` ou `P` | Botão `❚❚` no topo direito |
| Ligar / desligar som | `M` | Botão de som no menu |

Também suporta controles Bluetooth/USB (Gamepad).

## Testes Automatizados

```bash
node tests/game.test.mjs
```
