import React, { useEffect, useId, useState } from 'react';
import { useCameraText } from './messages';

interface ImagePickerProps {
  onPick: (file: File) => void;
  disabled?: boolean;
}

const firstImage = (files: FileList | null | undefined) =>
  Array.from(files ?? []).find((f) => f.type.startsWith('image/'));

/**
 * One way in for every photo: the file input (on phones it opens the camera,
 * on computers the file picker), dropping an image on the area, or pasting
 * one. The native input keeps it keyboard and screen-reader friendly.
 */
const ImagePicker: React.FC<ImagePickerProps> = ({ onPick, disabled = false }) => {
  const t = useCameraText();
  const id = useId();
  const [preview, setPreview] = useState<string>();
  const [dragging, setDragging] = useState(false);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const pick = (file: File | undefined) => {
    if (!file || disabled) return;
    setPreview(URL.createObjectURL(file));
    onPick(file);
  };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => pick(firstImage(event.clipboardData?.files));
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  return (
    <div
      className={`camera-picker${dragging ? ' camera-picker--dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        pick(firstImage(event.dataTransfer?.files));
      }}
    >
      <label className="camera-picker__label" htmlFor={id}>
        {t('picker.label')}
      </label>
      <input
        id={id}
        className="camera-picker__input"
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          pick(firstImage(event.currentTarget.files));
          // Picking the same file again should search again.
          event.currentTarget.value = '';
        }}
      />
      <p id={`${id}-hint`} className="camera-picker__hint">
        {t('picker.hint')}
      </p>
      {preview && <img className="camera-picker__preview" src={preview} alt={t('picker.preview')} />}
    </div>
  );
};

export default ImagePicker;
