import React, { useState, useEffect, useRef } from 'react';

interface EditDialogProps {
  title: string;
  initialValue: string;
  initialDescription?: string;
  initialColor?: string;
  onSave: (value: string, description?: string, color?: string) => void;
  onCancel: () => void;
}

const COLORS = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#84cc16',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#d946ef',
  '#f43f5e',
];

export const EditDialog: React.FC<EditDialogProps> = ({
  title,
  initialValue,
  initialDescription,
  initialColor,
  onSave,
  onCancel,
}) => {
  const [value, setValue] = useState(initialValue);
  const [description, setDescription] = useState(initialDescription || '');
  const [color, setColor] = useState(initialColor || COLORS[0]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.select();
    }
  }, []);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!value.trim()) return;
    onSave(
      value.trim(),
      initialDescription !== undefined ? description : undefined,
      initialColor ? color : undefined,
    );
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-app-inset backdrop-blur-sm animate-fade-in"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-app-surface border border-app-line rounded-xl p-5 shadow-2xl animate-scale-in shadow-black"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-bold text-app-text mb-4 uppercase tracking-wider">{title}</h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-app-muted font-mono uppercase mb-1">Nombre</label>
            <input
              ref={inputRef}
              type="text"
              className="w-full bg-app-surface border border-app-line rounded-lg px-3 py-2 text-sm text-app-text focus:border-brand-500 focus:ring-1 focus:ring-brand-500/50 outline-none transition-colors"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>

          {initialDescription !== undefined && (
            <div>
              <label className="block text-xs text-app-muted font-mono uppercase mb-1">
                Descripción
              </label>
              <textarea
                className="w-full bg-app-surface border border-app-line rounded-lg px-3 py-2 text-xs text-app-text focus:border-brand-500 focus:ring-1 focus:ring-brand-500/50 outline-none transition-colors resize-none h-20"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción opcional..."
              />
            </div>
          )}

          {initialColor && (
            <div>
              <label className="block text-xs text-app-muted font-mono uppercase mb-2">
                Etiqueta de Color
              </label>
              <div className="flex flex-wrap gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full transition-transform hover:scale-110 flex items-center justify-center border-2 ${color === c ? 'border-app-line scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-xs text-app-muted hover:text-app-text transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] text-xs font-bold rounded-lg shadow-lg shadow-brand-900/20 transition-all"
            >
              Guardar Cambios
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
