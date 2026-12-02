import React from 'react';
import clsx from 'clsx';
import { ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import { motion } from 'framer-motion';

export default function KPICard({ 
  title, 
  value, 
  icon: Icon, 
  alertType, 
  subtitle, 
  trend, 
  onClick,
  delay = 0
}) {
  const getIconColor = () => {
    if (alertType === 'warning') return 'text-amber-500 bg-amber-500/10 border border-amber-500/20';
    if (alertType === 'danger') return 'text-red-500 bg-red-500/10 border border-red-500/20';
    return 'text-brand-primary bg-brand-primary/10 border border-brand-primary/20';
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: "easeOut" }}
      className={clsx(
        "relative glass-card p-3 sm:p-5 overflow-hidden group flex flex-col justify-between min-h-[108px] md:min-h-[136px]",
        onClick && "cursor-pointer hover:-translate-y-0.5"
      )}
      role={onClick ? "link" : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={e => { if (onClick && e.key === "Enter") onClick(); }}
      onClick={onClick}
    >
      <div className="relative z-10 flex justify-between items-start gap-1 mb-2 sm:mb-4">
        <h3 className="text-sm font-medium text-text-secondary group-hover:text-white transition-colors">
          {title}
        </h3>
        {Icon && (
          <div className={clsx("shrink-0 p-1.5 sm:p-2 rounded-xl transition-transform duration-300 group-hover:scale-110 shadow-inner", getIconColor())}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      <div className="relative z-10 flex flex-col gap-1">
        <span className="font-heading text-4xl font-semibold text-white tabular-nums tracking-tight drop-shadow-md">
          {value}
        </span>
        
        {subtitle && (
          <div className="flex items-center text-xs mt-1 font-medium">
            {trend === 'up' && <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 mr-1" />}
            {trend === 'down' && <ArrowDownRight className="w-3.5 h-3.5 text-red-400 mr-1" />}
            {trend === 'neutral' && <Minus className="w-3.5 h-3.5 text-slate-400 mr-1" />}
            <span className={clsx(
              "text-text-secondary",
              trend === 'up' && "text-emerald-400",
              trend === 'down' && "text-red-400"
            )}>
              {subtitle}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
}
