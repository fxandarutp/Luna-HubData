import React from 'react';

export const AmbientBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none overflow-hidden bg-[#DFD8F3]"
    >
      {/* Top-left: LUNA Royal Purple (#7C3AED at 45%) */}
      <div
        className="absolute -top-[16%] -left-[10%] w-[58vw] h-[58vw] min-w-[480px] min-h-[480px] max-w-[900px] max-h-[900px] rounded-full blur-[120px] will-change-transform"
        style={{
          transform: 'translateZ(0)',
          background:
            'radial-gradient(circle, rgba(124, 58, 237, 0.45) 0%, rgba(124, 58, 237, 0.2) 48%, rgba(124, 58, 237, 0) 74%)',
        }}
      />

      {/* Center-right: Electric Orchid / Purple (#A855F7 at 38%) */}
      <div
        className="absolute top-[6%] -right-[8%] w-[54vw] h-[54vw] min-w-[440px] min-h-[440px] max-w-[840px] max-h-[840px] rounded-full blur-[130px] will-change-transform"
        style={{
          transform: 'translateZ(0)',
          background:
            'radial-gradient(circle, rgba(168, 85, 247, 0.38) 0%, rgba(168, 85, 247, 0.17) 50%, rgba(168, 85, 247, 0) 75%)',
        }}
      />

      {/* Bottom-left: Deep Indigo (#6366F1 at 30%) */}
      <div
        className="absolute -bottom-[14%] -left-[6%] w-[52vw] h-[52vw] min-w-[420px] min-h-[420px] max-w-[800px] max-h-[800px] rounded-full blur-[120px] will-change-transform"
        style={{
          transform: 'translateZ(0)',
          background:
            'radial-gradient(circle, rgba(99, 102, 241, 0.30) 0%, rgba(99, 102, 241, 0.12) 52%, rgba(99, 102, 241, 0) 76%)',
        }}
      />

      {/* Bottom-right: Rose / Magenta (#EC4899 at 25%) */}
      <div
        className="absolute -bottom-[12%] right-[6%] w-[48vw] h-[48vw] min-w-[380px] min-h-[380px] max-w-[740px] max-h-[740px] rounded-full blur-[130px] will-change-transform"
        style={{
          transform: 'translateZ(0)',
          background:
            'radial-gradient(circle, rgba(236, 72, 153, 0.25) 0%, rgba(236, 72, 153, 0.1) 50%, rgba(236, 72, 153, 0) 75%)',
        }}
      />

      {/* Subtle frosted noise / grain overlay for authentic Apple glass refraction */}
      <div
        className="glass-noise absolute inset-0 will-change-transform"
        style={{ transform: 'translateZ(0)' }}
      />
    </div>
  );
};
