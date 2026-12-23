import React, { useEffect } from 'react';
import { GlobalProvider } from './contexts/GlobalContext';
import { GenerationProvider } from './contexts/GenerationContext';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { AnimationProvider } from './lib/animation';
import { AppContent } from './components/AppContent';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ImageConversionProvider } from './contexts/ImageConversionContext';
import { ImageDialogsProvider } from './contexts/ImageDialogsContext';
import { installUiSounds } from './services/uiSounds';

function StudioContent() {
  const { preferences } = useTheme();
  useEffect(() => installUiSounds(), []);
  return (
    <AnimationProvider motion={preferences.motion === 'reduced' ? 'still' : undefined}>
      <ImageConversionProvider>
        <ImageDialogsProvider>
          {/* Any part of the interface loads on demand: without this, one that cannot leaves a blank page. */}
          <ErrorBoundary>
            <AppContent />
          </ErrorBoundary>
        </ImageDialogsProvider>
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
