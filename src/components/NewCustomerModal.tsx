import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Phone, UserCheck, UserPlus } from 'lucide-react';
import { Button, Field, inputCls, Modal, Notice } from './ui';
import { useApp } from '../context/AppContext';
import { Customer } from '../types';
import {
  findDuplicateCustomersByPhone,
  normalizeBangladeshiPhone,
  validateBangladeshiPhone,
} from '../utils/phone';

interface NewCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerCreated?: (customer: Customer) => void;
  onSelectExisting?: (customer: Customer) => void;
  initialPhone?: string;
}

export const NewCustomerModal: React.FC<NewCustomerModalProps> = ({
  isOpen,
  onClose,
  onCustomerCreated,
  onSelectExisting,
  initialPhone = '',
}) => {
  const { customers, addCustomer, openCustomerProfile } = useApp();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState(initialPhone);
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [submittedError, setSubmittedError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && initialPhone) {
      setPhone(initialPhone);
    }
  }, [isOpen, initialPhone]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const phoneValidation = useMemo(() => validateBangladeshiPhone(phone), [phone]);
  const duplicateMatches = useMemo(
    () => findDuplicateCustomersByPhone(customers, phone),
    [customers, phone]
  );

  if (!isOpen) return null;

  const resetAndClose = () => {
    setName('');
    setPhone('');
    setAddress('');
    setEmail('');
    setConfirmDuplicate(false);
    setSubmittedError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setSubmittedError('Customer full name is required.');
      return;
    }
    const validation = validateBangladeshiPhone(phone);
    if (!validation.valid) {
      setSubmittedError(validation.error || 'Please enter a valid Bangladeshi mobile number.');
      return;
    }
    if (duplicateMatches.length > 0 && !confirmDuplicate) {
      setSubmittedError(
        'A customer with this normalized mobile number already exists. Open the existing profile or confirm creating a separate record.'
      );
      return;
    }

    setSaving(true);
    const created = await addCustomer({
      name: name.trim(),
      phone: phone.trim(),
      normalizedPhone: normalizeBangladeshiPhone(phone) || undefined,
      address: address.trim(),
      email: email.trim() || undefined,
    });
    setSaving(false);
    if (!created) {
      setSubmittedError('Could not save customer to database. Please try again.');
      return;
    }
    if (onCustomerCreated) {
      onCustomerCreated(created);
    }
    resetAndClose();
  };

  const handleOpenExisting = (existing: Customer) => {
    if (onSelectExisting) {
      onSelectExisting(existing);
      resetAndClose();
    } else {
      resetAndClose();
      openCustomerProfile(existing.id);
    }
  };

  return (
    <Modal
      size="md"
      icon={UserPlus}
      title="Add customer"
      ariaLabel="Add New Customer"
      description="Shared across all showrooms, with a duplicate check on the mobile number."
      onClose={resetAndClose}
      footer={
        <>
          <Button onClick={resetAndClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="new-customer-form" disabled={saving}>
            {saving ? 'Saving...' : 'Save customer'}
          </Button>
        </>
      }
    >
      <form id="new-customer-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
        <Field label="Full name" required>
          <input
            type="text"
            required
            placeholder="e.g. Tariqul Islam"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSubmittedError(null);
            }}
            className={inputCls}
          />
        </Field>

        <div>
          <label className="block text-[12.5px] font-medium text-on-surface mb-1.5">
            Mobile number (Bangladesh) <span className="text-error">*</span>
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              required
              placeholder="e.g. 01761111111 or +8801761111111"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setConfirmDuplicate(false);
                setSubmittedError(null);
              }}
              className={`${inputCls} pl-9 font-mono ${
                phone.trim().length > 0 && !phoneValidation.valid ? '!border-error' : ''
              }`}
            />
          </div>
          <div className="mt-1.5 text-[12px]">
            {phone.trim().length === 0 ? (
              <span className="text-on-surface-variant">Accepts 017…, +88017…, 88017… or 17…; spaces and hyphens are fine.</span>
            ) : phoneValidation.valid ? (
              <span className="inline-flex items-center gap-1 text-success font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Valid mobile · search key <span className="font-mono font-semibold">{phoneValidation.normalized}</span>
              </span>
            ) : (
              <span className="text-error font-medium">{phoneValidation.error}</span>
            )}
          </div>
        </div>

        {duplicateMatches.length > 0 && (
          <div className="rounded-xl border border-warning-border bg-warning-container p-4 flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
              <div>
                <p className="text-[13px] font-semibold text-on-warning-container">
                  A customer with this number already exists ({phoneValidation.normalized})
                </p>
                <p className="text-[12px] text-on-warning-container mt-0.5">
                  Open the existing profile to avoid duplicates, or confirm below if this is a family member sharing the phone.
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {duplicateMatches.map((match) => (
                <div key={match.id} className="rounded-xl bg-surface border border-warning-border px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-on-surface truncate">{match.name}</p>
                    <p className="text-[12px] text-on-surface-variant truncate">
                      <span className="font-mono">{match.phone}</span> · {match.address}
                    </p>
                  </div>
                  <Button size="sm" variant="primary" icon={UserCheck} onClick={() => handleOpenExisting(match)}>
                    {onSelectExisting ? 'Use existing' : 'Open profile'}
                  </Button>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2.5 cursor-pointer text-[12.5px] font-medium text-on-warning-container">
              <input
                type="checkbox"
                checked={confirmDuplicate}
                onChange={(e) => {
                  setConfirmDuplicate(e.target.checked);
                  setSubmittedError(null);
                }}
                className="w-4 h-4 rounded"
              />
              Create a separate record anyway (shared or family number)
            </label>
          </div>
        )}

        <Field label="Delivery address" required>
          <input type="text" required placeholder="House, road, area, city" value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
        </Field>

        <Field label="Email" hint="Optional">
          <input type="email" placeholder="customer@email.com" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </Field>

        {submittedError && <Notice tone="error">{submittedError}</Notice>}
      </form>
    </Modal>
  );
};
