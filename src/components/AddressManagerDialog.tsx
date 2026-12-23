import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { MapPin, Plus, Pencil, Trash2, Check, Loader2, ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface BuyerAddress {
  id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  defaultName?: string;
  defaultPhone?: string;
  addresses: BuyerAddress[];
  selectedId: string | null;
  onSelect: (addr: BuyerAddress) => void;
  onChanged: (next: BuyerAddress[]) => void;
}

export function AddressManagerDialog({
  open,
  onOpenChange,
  sessionId,
  defaultName = "",
  defaultPhone = "",
  addresses,
  selectedId,
  onSelect,
  onChanged,
}: Props) {
  const [editing, setEditing] = useState<BuyerAddress | "new" | null>(null);
  const [label, setLabel] = useState("Home");
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setEditing(null);
      return;
    }
    if (addresses.length === 0) {
      openForm("new");
    }
  }, [open]);

  const openForm = (target: BuyerAddress | "new") => {
    setEditing(target);
    if (target === "new") {
      setLabel("Home");
      setRecipientName(defaultName);
      setPhone(defaultPhone);
      setLine1("");
      setLine2("");
      setCity("");
      setState("");
      setPincode("");
      setIsDefault(addresses.length === 0);
    } else {
      setLabel(target.label || "Home");
      setRecipientName(target.recipient_name);
      setPhone(target.phone);
      setLine1(target.address_line1);
      setLine2(target.address_line2 || "");
      setCity(target.city);
      setState(target.state);
      setPincode(target.pincode);
      setIsDefault(target.is_default);
    }
  };

  const refresh = async (): Promise<BuyerAddress[]> => {
    const { data, error } = await (supabase as any).rpc("list_buyer_addresses", {
      _session_id: sessionId,
    });
    if (error) {
      console.error("Error loading addresses:", error);
      return addresses;
    }
    const list = (data ?? []) as BuyerAddress[];
    onChanged(list);
    return list;
  };

  const handleSave = async () => {
    const cleanPhone = phone.replace(/\D/g, "").slice(-10);
    const cleanPin = pincode.replace(/\D/g, "").slice(0, 6);
    if (!recipientName.trim() || !line1.trim() || !city.trim() || !state.trim()) {
      toast.error("Please fill name, address, city, and state.");
      return;
    }
    if (cleanPhone.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      toast.error("Please enter a valid 6-digit pincode.");
      return;
    }

    setSaving(true);
    const { data, error } = await (supabase as any).rpc("save_buyer_address", {
      _session_id: sessionId,
      _id: editing && editing !== "new" ? editing.id : null,
      _label: label.trim() || "Home",
      _recipient_name: recipientName.trim(),
      _phone: cleanPhone,
      _address_line1: line1.trim(),
      _address_line2: line2.trim() || null,
      _city: city.trim(),
      _state: state.trim(),
      _pincode: cleanPin,
      _is_default: isDefault,
    });
    setSaving(false);

    if (error) {
      toast.error(error.message || "Could not save address.");
      return;
    }

    const saved = data as BuyerAddress;
    await refresh();
    onSelect(saved);
    toast.success(editing === "new" ? "Address saved!" : "Address updated!");
    setEditing(null);
    if (editing === "new") onOpenChange(false);
  };

  const handleDelete = async (addr: BuyerAddress) => {
    setDeletingId(addr.id);
    const { error } = await (supabase as any).rpc("delete_buyer_address", {
      _session_id: sessionId,
      _id: addr.id,
    });
    setDeletingId(null);
    if (error) {
      toast.error("Could not delete address.");
      return;
    }
    const next = await refresh();
    if (selectedId === addr.id && next.length > 0) {
      onSelect(next[0]);
    }
    toast.success("Address removed.");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[88vh] flex flex-col gap-0 p-0 overflow-hidden">
        <DialogHeader className="p-5 pb-3 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            {editing && addresses.length > 0 && (
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-muted-foreground hover:text-foreground -ml-1"
                aria-label="Back to saved addresses"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <MapPin className="w-4 h-4 text-secondary" />
            {editing ? (editing === "new" ? "Add Delivery Address" : "Edit Address") : "Saved Addresses"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "Used for live Delhivery shipping quotes and faster dispatch."
              : "Pick an address for this order or manage your saved addresses."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-2.5">
          {editing ? (
            <>
              <div className="flex gap-1.5">
                {["Home", "Office", "Hostel", "Other"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLabel(preset)}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-xs font-semibold border transition",
                      label === preset
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/40 text-muted-foreground border-border hover:text-foreground"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2 sm:col-span-1">
                  <Label className="text-xs">Full Name *</Label>
                  <Input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder="Trainer Name" className="h-9" />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Label className="text-xs">Mobile Number *</Label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="10-digit number" className="h-9" />
                </div>
              </div>
              <div>
                <Label className="text-xs">House / Flat / Street Address *</Label>
                <Input value={line1} onChange={(e) => setLine1(e.target.value)} placeholder="Flat 4B, Green Park Apartments" className="h-9" />
              </div>
              <div>
                <Label className="text-xs">Area / Landmark (optional)</Label>
                <Input value={line2} onChange={(e) => setLine2(e.target.value)} placeholder="Near Metro Station" className="h-9" />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <Label className="text-xs">Pincode *</Label>
                  <Input value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="110001" className="h-9 tabular-nums" />
                </div>
                <div>
                  <Label className="text-xs">City *</Label>
                  <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="New Delhi" className="h-9" />
                </div>
                <div>
                  <Label className="text-xs">State *</Label>
                  <Input value={state} onChange={(e) => setState(e.target.value)} placeholder="Delhi" className="h-9" />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                <Label htmlFor="addr-default" className="text-xs font-medium cursor-pointer">
                  Set as default address
                </Label>
                <Switch id="addr-default" checked={isDefault} onCheckedChange={setIsDefault} />
              </div>
            </>
          ) : (
            <>
              {addresses.map((addr) => {
                const isSelected = addr.id === selectedId;
                return (
                  <div
                    key={addr.id}
                    onClick={() => {
                      onSelect(addr);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "rounded-lg border p-3 cursor-pointer transition",
                      isSelected ? "border-primary bg-primary/5" : "border-border bg-background/40 hover:border-primary/40"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">{addr.label}</Badge>
                          {addr.is_default && (
                            <Badge className="text-[10px] px-1.5 py-0 bg-secondary/20 text-secondary border-0">Default</Badge>
                          )}
                          {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                        </div>
                        <p className="font-semibold text-sm mt-1 truncate">
                          {addr.recipient_name} <span className="text-muted-foreground font-normal">· {addr.phone}</span>
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                          {addr.address_line1}{addr.address_line2 ? `, ${addr.address_line2}` : ""}, {addr.city}, {addr.state} – {addr.pincode}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={(e) => {
                            e.stopPropagation();
                            openForm(addr);
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:bg-destructive/15"
                          disabled={deletingId === addr.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(addr);
                          }}
                        >
                          {deletingId === addr.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => openForm("new")}
              >
                <Plus className="w-4 h-4 mr-1.5" /> Add New Address
              </Button>
            </>
          )}
        </div>

        {editing && (
          <DialogFooter className="shrink-0 border-t border-border p-4 bg-card gap-2">
            {addresses.length > 0 && (
              <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={saving}>
                Cancel
              </Button>
            )}
            <Button type="button" onClick={handleSave} disabled={saving} className="gradient-gold text-primary-foreground font-bold">
              {saving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Save Address
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
