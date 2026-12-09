import React, { useEffect } from 'react';
import { GlobalProvider } from './contexts/GlobalContext';
import { GenerationProvider } from './contexts/GenerationContext';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { AnimationProvider } from './lib/animation';
import { AppContent } from './components/AppContent';
import { ImageConversionProvider } from './contexts/ImageConversionContext';
import { installUiSounds } from './services/uiSounds';

function StudioContent() {
  const { preferences } = useTheme();
  useEffect(() => installUiSounds(), []);
  return (
    <AnimationProvider motion={preferences.motion === 'reduced' ? 'still' : undefined}>
      <ImageConversionProvider>
        <AppContent />
      </ImageConversionProvider>
    </AnimationProvider>
  );
}

const App: React.FC = () => {
  return (
    <GlobalProvider>
      <GenerationProvider>
        <ThemeProvider>
          <StudioContent />
        </ThemeProvider>
      </GenerationProvider>
    </GlobalProvider>
  );
};

export default App;
