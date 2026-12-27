import React from 'react';
import { useCameraText } from '../messages';

/** "Read my card": filled in by the card reader (Tesseract.js + the shared matcher). */
const ReadMyCard: React.FC = () => {
  const t = useCameraText();
  return (
    <div className="camera-card">
      <h2>{t('card.title')}</h2>
    </div>
  );
};

export default ReadMyCard;
