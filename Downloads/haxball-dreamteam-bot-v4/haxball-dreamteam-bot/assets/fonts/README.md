# 🎨 Fonte de Emojis - Noto Color Emoji

## ⚠️ IMPORTANTE: Baixar a fonte

Para que **TODOS os emojis** apareçam corretamente nas imagens das cartas (🅿️ 🔥 😳 ⚽ 👑 💀 etc.), você precisa baixar a fonte **Noto Color Emoji**.

### 📥 Download

**Opção 1 - Download Direto:**
```
https://github.com/googlefonts/noto-emoji/raw/main/fonts/NotoColorEmoji.ttf
```

**Opção 2 - Via Terminal:**
```bash
# No diretório raiz do projeto
cd assets/fonts
curl -L -O https://github.com/googlefonts/noto-emoji/raw/main/fonts/NotoColorEmoji.ttf
```

**Opção 3 - Windows PowerShell:**
```powershell
cd assets\fonts
Invoke-WebRequest -Uri "https://github.com/googlefonts/noto-emoji/raw/main/fonts/NotoColorEmoji.ttf" -OutFile "NotoColorEmoji.ttf"
```

### 📂 Estrutura Final

Depois do download, a estrutura deve ficar assim:

```
haxball-dreamteam-bot/
├── assets/
│   └── fonts/
│       ├── NotoColorEmoji.ttf  ← ARQUIVO AQUI
│       └── README.md
├── src/
│   └── utils/
│       └── simpleImageGenerator.js
└── ...
```

### ✅ Verificação

Se a fonte foi carregada corretamente, você verá no console:

```
✅ Fonte Noto Color Emoji carregada com sucesso!
```

Se NÃO foi encontrada:

```
⚠️ Fonte Noto Color Emoji não encontrada. Emojis podem não renderizar corretamente.
   Baixe de: https://github.com/googlefonts/noto-emoji/raw/main/fonts/NotoColorEmoji.ttf
   Coloque em: assets/fonts/NotoColorEmoji.ttf
```

### 🎯 Por que essa fonte?

- **Arial, Times, etc. NÃO têm emojis** → Canvas renderiza "?" ou quadrados
- **Noto Color Emoji** → Fonte oficial do Google com TODOS os emojis Unicode
- **Funciona com qualquer emoji** → Não precisa converter manualmente

### 🔧 Como funciona?

O código em `simpleImageGenerator.js` registra a fonte no início:

```javascript
const { createCanvas, registerFont } = require('canvas');

registerFont('./assets/fonts/NotoColorEmoji.ttf', { family: 'Emoji' });
```

E usa ao renderizar avatares:

```javascript
ctx.font = '40px Emoji, Arial'; // Emoji primeiro, Arial como fallback
ctx.fillText(avatarText, avatarX, avatarY);
```

### 📝 Licença

Noto Color Emoji é licenciada sob [SIL Open Font License 1.1](https://scripts.sil.org/OFL)  
✅ Pode ser usada comercialmente  
✅ Pode ser redistribuída  
✅ Pode ser modificada

---

**🚀 Pronto! Agora todas as cartas vão mostrar emojis perfeitamente!**
