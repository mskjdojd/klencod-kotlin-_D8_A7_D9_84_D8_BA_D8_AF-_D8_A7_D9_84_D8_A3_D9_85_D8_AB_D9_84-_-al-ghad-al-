import React, { useState } from 'react';
import { GraduationCap } from 'lucide-react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
}

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md' }) => {
  const [imgError, setImgError] = useState(false);

  const dims =
    size === 'sm'
      ? 'h-9 w-9 rounded-lg'
      : size === 'lg'
        ? 'h-16 w-16 rounded-2xl'
        : 'h-11 w-11 rounded-xl';

  if (imgError) {
    return (
      <div
        className={`${dims} flex items-center justify-center bg-navy-900 text-gold-400 border border-gold-500/40 shrink-0`}
        aria-label="شعار الغد الأمثل"
      >
        <GraduationCap className={size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-8 w-8' : 'h-6 w-6'} />
      </div>
    );
  }

  return (
    <img
      src="/src/assets/images/school_emblem_logo_1797258470400.jpg"
      alt="شعار منصة الغد الأمثل"
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${dims} object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0`}
    />
  );
};
