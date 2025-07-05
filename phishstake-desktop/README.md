# PhishStake Desktop

A desktop application for phishing detection and prevention using AI-powered threat intelligence.

## Technologies

- **Electron** - Cross-platform desktop application framework
- **TypeScript** - Type-safe JavaScript development
- **Google Gemini AI** - AI-powered threat analysis

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create a `.env` file in the root directory with your API keys:
```env
GEMINI_API_KEY=your_gemini_api_key_here
```

3. Build the TypeScript files:
```bash
npm run build
```

4. Start the application:
```bash
npm start
```

## Development

- `npm run dev` - Build and start in development mode
- `npm run build` - Compile TypeScript to JavaScript
- `npm run lint` - Run ESLint on TypeScript files
- `npm run clean` - Remove compiled files

## Project Structure

```
src/
├── index.ts          # Main Electron process
├── preload.ts         # Preload script for renderer communication
├── index.html         # Main application window
├── index.css          # Application styles
└── utils/
    ├── gemini.ts      # Google Gemini AI integration
    └── renderer.ts    # Renderer process logic
```

## Features

- Screen capture and monitoring
- AI-powered phishing detection
- Real-time threat analysis
- Cross-platform desktop support

## Building for Production

```bash
npm run make
```

This will create platform-specific distributions in the `out/` directory. 