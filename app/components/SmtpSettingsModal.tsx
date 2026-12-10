"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { X, Server, Save } from "lucide-react";
import { SmtpConfig } from "../types/mail";
import { backdropVariants, hoverScaleProps, modalVariants } from "../../lib/motion";

interface SmtpSettingsModalProps {
  config: SmtpConfig;
  onSave: (updated: SmtpConfig) => void;
  onClose: () => void;
}

export default function SmtpSettingsModal({
  config,
  onSave,
  onClose,
}: SmtpSettingsModalProps) {
  const [form, setForm] = useState<SmtpConfig>(config);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...form,
      connected: Boolean(form.host.trim()),
    });
    onClose();
  };

  return (
    <motion.div
      variants={backdropVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <motion.div
        variants={modalVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        className="bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] w-full max-w-xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#f8f8f6] border-b border-[#e5e7e2] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#003298]/10 text-[#003298] flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#181c1a]">
                SMTP Server Settings
              </h2>
              <p className="text-xs text-[#5a655e]">
                Configure outbound business mail relay & domain
              </p>
            </div>
          </div>
          <motion.button
            {...hoverScaleProps}
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </motion.button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Host
              </label>
              <input
                type="text"
                value={form.host}
                placeholder="smtp.yourdomain.com"
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Port
              </label>
              <input
                type="number"
                value={form.port}
                onChange={(e) =>
                  setForm({ ...form, port: Number(e.target.value) || 587 })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Security Protocol
              </label>
              <select
                value={form.security}
                onChange={(e) =>
                  setForm({
                    ...form,
                    security: e.target.value as SmtpConfig["security"],
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] bg-white focus:border-[#1a73e8] focus:outline-none"
              >
                <option value="STARTTLS">STARTTLS (587)</option>
                <option value="SSL/TLS">SSL/TLS (465)</option>
                <option value="NONE">None</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Sender Domain
              </label>
              <input
                type="text"
                value={form.senderDomain}
                placeholder="yourdomain.com"
                onChange={(e) =>
                  setForm({ ...form, senderDomain: e.target.value })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Username
              </label>
              <input
                type="text"
                value={form.username}
                placeholder="mail@yourdomain.com"
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Password
              </label>
              <input
                type="password"
                value={form.password}
                placeholder="••••••••••••"
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#f1f3f4]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-[#444746] hover:bg-[#f1f3f4] cursor-pointer"
            >
              Cancel
            </button>
            <motion.button
              {...hoverScaleProps}
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#003298] hover:bg-[#046638] text-white text-xs font-medium cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </motion.button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
