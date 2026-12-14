"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowLeft, CheckCircle2 } from "lucide-react";
import BrandLogo from "../components/ui/BrandLogo";
import CustomSelect from "../components/ui/CustomSelect";
import { hoverScaleProps, pageVariants } from "../../lib/motion";

type SignupStep =
  | "name"
  | "basic"
  | "username"
  | "password"
  | "recovery"
  | "review"
  | "terms";

const MONTHS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

const GENDERS = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Rather not say" },
  { value: "custom", label: "Custom" },
];

export default function SignupPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<SignupStep>("name");
  const [defaultDomain, setDefaultDomain] = useState("test.kalpitevolution.in");

  // Form data
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const [gender, setGender] = useState("");

  const [username, setUsername] = useState("");
  const [usernameIssue, setUsernameIssue] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [checkingUser, setCheckingUser] = useState(false);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [recoveryEmail, setRecoveryEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    fetch("/api/auth/signup")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.defaultDomain) setDefaultDomain(d.defaultDomain);
      })
      .catch(() => null);
    return () => clearTimeout(id);
  }, []);

  const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");
  const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9.]/g, "");
  const fullEmail = `${cleanUser}@${defaultDomain}`;

  const handleNameNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) {
      setError("Enter first name.");
      return;
    }
    setError("");
    setStep("basic");
  };

  const handleBasicNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || !day || !year || !gender) {
      setError("Please fill in your birthday and gender.");
      return;
    }
    const dayNum = Number(day);
    const yearNum = Number(year);
    if (
      !Number.isFinite(dayNum) ||
      dayNum < 1 ||
      dayNum > 31 ||
      !Number.isFinite(yearNum) ||
      yearNum < 1920 ||
      yearNum > new Date().getFullYear()
    ) {
      setError("Please enter a valid day and year.");
      return;
    }
    setError("");
    setStep("username");
  };

  const handleUsernameNext = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = username.trim();
    if (!raw) {
      setUsernameIssue("Enter a username.");
      setSuggestions([]);
      return;
    }

    const isValidRules =
      /^[a-z0-9]+(\.[a-z0-9]+)*$/.test(raw) &&
      raw.length >= 3 &&
      raw.length <= 30;

    setError("");
    setCheckingUser(true);
    try {
      const res = await fetch(
        `/api/auth/signup?username=${encodeURIComponent(raw)}`
      );
      const data = await res.json();
      if (data?.defaultDomain) setDefaultDomain(data.defaultDomain);

      if (!isValidRules || data?.valid === false) {
        setUsernameIssue(
          raw.length < 3 || raw.length > 30
            ? "Username must be between 3 and 30 characters."
            : "Only lowercase letters (a-z), numbers (0-9), and periods (.) are allowed."
        );
        setSuggestions(Array.isArray(data?.suggestions) ? data.suggestions : []);
        return;
      }

      if (data?.available === false) {
        setUsernameIssue("That username is taken. Try another.");
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        return;
      }

      setUsernameIssue("");
      setSuggestions([]);
      setStep("password");
    } catch {
      setError("Unable to verify username availability.");
    } finally {
      setCheckingUser(false);
    }
  };

  const handlePasswordNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setError("Use 6 characters or more for your password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Those passwords didn't match. Try again.");
      return;
    }
    setError("");
    setStep("recovery");
  };

  const handleRecoveryNext = (skip = false) => {
    if (!skip && recoveryEmail.trim() && !recoveryEmail.includes("@")) {
      setError("Please enter a valid recovery email address.");
      return;
    }
    if (skip) setRecoveryEmail("");
    setError("");
    setStep("review");
  };

  const handleCreateAccount = async () => {
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: cleanUser,
          password,
          recoveryEmail: recoveryEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to create account.");
      }
      router.push("/inbox");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create account."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-4">
        <div className="w-full max-w-4xl h-[380px] bg-white rounded-3xl border border-[#e5e7e2] animate-pulse" />
      </div>
    );
  }

  const STEP_COPY: Record<SignupStep, { title: string; subtitle: string }> = {
    name: {
      title: "Create a OneBox Account",
      subtitle: "Enter your name",
    },
    basic: {
      title: "Basic information",
      subtitle: "Enter your birthday and gender",
    },
    username: {
      title: "How you'll sign in",
      subtitle: `Create a OneBox address (@${defaultDomain}) for signing in to your account.`,
    },
    password: {
      title: "Create a strong password",
      subtitle:
        "Create a strong password with a mix of letters, numbers and symbols.",
    },
    recovery: {
      title: "Add recovery email",
      subtitle:
        "The address where OneBox can contact you if there's unusual activity in your account or if you get locked out.",
    },
    review: {
      title: "Review your account info",
      subtitle: "You can use this email address to sign in later.",
    },
    terms: {
      title: "Privacy and Terms",
      subtitle:
        "To create a OneBox Account, review and agree to the OneBox Terms of Service and Privacy Policy.",
    },
  };

  return (
    <div className="min-h-screen bg-[#f8f8f6] flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <motion.div
        variants={pageVariants}
        initial="initial"
        animate="animate"
        className="w-full max-w-4xl"
      >
        <div className="bg-white rounded-3xl border border-[#e5e7e2] shadow-[0_12px_40px_rgba(24,28,26,0.06)] p-7 sm:p-10">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-start">
            {/* Left Branding & Dynamic Heading */}
            <div className="space-y-4">
              <BrandLogo size="md" showSubtitle />

              <AnimatePresence mode="wait">
                <motion.div
                  key={`heading-${step}`}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-2 pt-2"
                >
                  <h1 className="text-2xl sm:text-3xl font-semibold text-[#181c1a] tracking-tight">
                    {STEP_COPY[step].title}
                  </h1>
                  <p className="text-sm text-[#5a655e] leading-relaxed">
                    {STEP_COPY[step].subtitle}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Right Step Content */}
            <div className="md:pt-4">
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 px-4 py-2.5 rounded-xl bg-[#4a007e]/8 border border-[#4a007e]/25 text-xs font-medium text-[#4a007e] flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </motion.div>
              )}

              <AnimatePresence mode="wait">
                {step === "name" && (
                  <motion.form
                    key="step-name"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleNameNext}
                    className="space-y-4"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
                        First name
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="First name"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Last name (optional)"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-3">
                      <Link
                        href="/login"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#003298] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Sign in instead
                      </Link>
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>
                  </motion.form>
                )}

                {step === "basic" && (
                  <motion.form
                    key="step-basic"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleBasicNext}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-3 gap-2.5">
                      <CustomSelect
                        value={month}
                        onChange={setMonth}
                        placeholder="Month"
                        options={MONTHS}
                      />
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                        placeholder="Day"
                        className="px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:outline-none text-[#181c1a]"
                      />
                      <input
                        type="number"
                        min={1920}
                        max={new Date().getFullYear()}
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                        placeholder="Year"
                        className="px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:outline-none text-[#181c1a]"
                      />
                    </div>

                    <CustomSelect
                      value={gender}
                      onChange={setGender}
                      placeholder="Gender"
                      options={GENDERS}
                    />

                    <div className="flex items-center justify-between pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep("name");
                        }}
                        className="text-xs font-medium text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        Back
                      </button>
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>
                  </motion.form>
                )}

                {step === "username" && (
                  <motion.form
                    key="step-username"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleUsernameNext}
                    className="space-y-4"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
                        Username
                      </label>
                      <div
                        className={`flex items-center rounded-xl border px-3.5 py-2.5 transition-colors ${
                          usernameIssue
                            ? "border-[#4a007e] ring-2 ring-[#4a007e]/15"
                            : "border-[#e5e7e2] focus-within:border-[#003298] focus-within:ring-2 focus-within:ring-[#003298]/15"
                        }`}
                      >
                        <input
                          type="text"
                          required
                          autoFocus
                          value={username}
                          onChange={(e) => {
                            setUsername(e.target.value);
                            setUsernameIssue("");
                            setSuggestions([]);
                          }}
                          placeholder="username"
                          className="w-full text-sm text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-xs font-medium text-[#5a655e] shrink-0 pl-2">
                          @{defaultDomain}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5a655e] mt-1.5">
                        You can use lowercase letters, numbers &amp; periods
                      </p>

                      {usernameIssue && (
                        <div className="mt-2.5 space-y-1.5">
                          <p className="text-xs font-medium text-[#4a007e] flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            {usernameIssue}
                          </p>
                          {suggestions.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-[#5a655e]">Available:</span>
                              {suggestions.map((sug) => (
                                <button
                                  key={sug}
                                  type="button"
                                  onClick={() => {
                                    setUsername(sug);
                                    setUsernameIssue("");
                                    setSuggestions([]);
                                  }}
                                  className="text-[#003298] font-medium hover:underline cursor-pointer"
                                >
                                  {sug}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep("basic");
                        }}
                        className="text-xs font-medium text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        Back
                      </button>
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        disabled={checkingUser}
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        {checkingUser ? "Checking..." : "Next"}
                      </motion.button>
                    </div>
                  </motion.form>
                )}

                {step === "password" && (
                  <motion.form
                    key="step-password"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handlePasswordNext}
                    className="space-y-4"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
                        Password
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>
                    <div>
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                      <label className="inline-flex items-center gap-2 mt-3 text-xs text-[#181c1a] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showPassword}
                          onChange={(e) => setShowPassword(e.target.checked)}
                          className="w-4 h-4 accent-[#003298] rounded cursor-pointer"
                        />
                        <span>Show password</span>
                      </label>
                    </div>

                    <div className="flex items-center justify-between pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep("username");
                        }}
                        className="text-xs font-medium text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        Back
                      </button>
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>
                  </motion.form>
                )}

                {step === "recovery" && (
                  <motion.div
                    key="step-recovery"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-5"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
                        Recovery email address
                      </label>
                      <input
                        type="email"
                        autoFocus
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="backup@gmail.com"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => handleRecoveryNext(true)}
                        className="px-5 py-2.5 rounded-full border border-[#e5e7e2] hover:bg-[#f2f3ef] text-xs font-semibold text-[#003298] cursor-pointer transition-colors"
                      >
                        Skip
                      </button>
                      <motion.button
                        {...hoverScaleProps}
                        type="button"
                        onClick={() => handleRecoveryNext(false)}
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>
                  </motion.div>
                )}

                {step === "review" && (
                  <motion.div
                    key="step-review"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-6"
                  >
                    <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-full bg-[#046638] text-white flex items-center justify-center text-sm font-semibold shrink-0">
                        {(firstName[0] || "O").toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#181c1a] truncate">
                          {fullName}
                        </p>
                        <p className="text-xs text-[#5a655e] truncate">
                          {fullEmail}
                        </p>
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-[#046638] ml-auto shrink-0" />
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={() => setStep("recovery")}
                        className="text-xs font-medium text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        Back
                      </button>
                      <motion.button
                        {...hoverScaleProps}
                        type="button"
                        onClick={() => setStep("terms")}
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>
                  </motion.div>
                )}

                {step === "terms" && (
                  <motion.div
                    key="step-terms"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-5"
                  >
                    <div className="max-h-60 overflow-y-auto pr-2 space-y-3 text-xs text-[#5a655e] leading-relaxed border border-[#e5e7e2] rounded-2xl p-4 bg-[#f8f8f6]">
                      <p className="font-semibold text-[#181c1a]">
                        Data we store for your OneBox Account
                      </p>
                      <ul className="list-disc pl-4 space-y-1.5">
                        <li>
                          Your display name, mailbox address ({fullEmail}), and
                          optional recovery email.
                        </li>
                        <li>
                          Encrypted IMAP/SMTP credentials and session cookies so
                          you can send, receive, and switch accounts seamlessly.
                        </li>
                        <li>
                          Labels, snooze schedules, and scheduled emails inside
                          your OneBox workspace.
                        </li>
                      </ul>
                      <p className="font-semibold text-[#181c1a] pt-1">
                        You&apos;re in control
                      </p>
                      <p>
                        You can update your display name, change your password,
                        or manage your mailbox storage anytime from{" "}
                        <strong className="text-[#003298]">
                          Manage your OneBox Account
                        </strong>
                        .
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-1">
                      <Link
                        href="/login"
                        className="px-5 py-2.5 rounded-full border border-[#e5e7e2] hover:bg-[#f2f3ef] text-xs font-semibold text-[#5a655e] transition-colors"
                      >
                        Cancel
                      </Link>
                      <motion.button
                        {...hoverScaleProps}
                        type="button"
                        disabled={submitting}
                        onClick={handleCreateAccount}
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        {submitting ? "Creating..." : "I agree"}
                      </motion.button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 px-2 flex flex-wrap items-center justify-between text-[11px] text-[#5a655e]">
          <span>OneBox Business Mail</span>
          <span>Default domain: @{defaultDomain}</span>
        </div>
      </motion.div>
    </div>
  );
}
