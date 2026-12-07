"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format, addDays } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/hooks/use-toast';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  ArrowLeft,
  Loader2,
  Plus,
  Upload,
  User,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { MemberStatusToggle } from '@/components/member-status-toggle';
import { addDaysToDateKey, gymDateKey } from '@/lib/gym-time';
import { validateImageFile, compressImage, blobToFile, storagePathFromPublicUrl } from '@/lib/image-utils';

const MEMBER_PHOTO_BUCKET = 'gym.members';

type UserType = {
  id: string;
  member_id: number;
  name: string;
  phone: string;
  email: string | null;
  image_url: string | null;
  status: boolean;
  created_at: string;
  address: string | null;
  gender: string | null;
  remarks: string | null;
};

type SubscriptionType = {
  id: string;
  created_at: string;
  total_days: number;
  expiration_date: string; // Added property
  session?: 'morning' | 'afternoon' | 'night' | null;
};

const userSchema = z.object({
  name: z.string().min(2, { message: 'Name must be at least 2 characters.' }),
  phone: z.string().min(10, { message: 'Please enter a valid phone number.' }),
  email: z.string().email({ message: 'Please enter a valid email.' }).optional().or(z.literal('')),
  status: z.boolean(),
  address: z.string().optional().or(z.literal('')),
  gender: z.string().optional().or(z.literal('')),
   remarks: z.string().optional().or(z.literal('')),
});

const subscriptionSchema = z.object({
  total_days: z.number({ required_error: 'Total days is required' }).min(1, { message: 'Total days must be at least 1' }),
  session: z.enum(['morning', 'afternoon', 'night'], {
    required_error: 'Please select a session time',
  }),
});

// Add function to calculate subscription status
const getSubscriptionStatus = (subscription: SubscriptionType) => {
  if (!subscription) {
    return { 
      status: 'No subscription', 
      variant: 'outline' as const,
      daysText: 'No subscription'
    };
  }

  const today = new Date();
  const expirationDate = new Date(subscription.expiration_date);
  const remainingDays = Math.ceil((expirationDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  // If subscription has expired
  if (remainingDays <= 0) {
    return { 
      status: 'Expired',
      variant: 'destructive' as const,
      daysText: 'Subscription expired'
    };
  }
  
  // If less than or equal to 7 days remaining
  if (remainingDays <= 7) {
    return { 
      status: 'Expiring Soon',
      variant: 'default' as const,
      daysText: `${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} remaining`
    };
  }
  
  // Active with more than 7 days remaining
  return { 
    status: 'Active',
    variant: 'outline' as const,
    daysText: `${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} remaining`
  };
};



// Add function to format member ID with leading zeros
const formatMemberId = (id: number) => {
  return id.toString().padStart(5, '0');
};

export default function UserProfile({
  user,
  subscriptions,
}: {
  user: UserType;
  subscriptions: SubscriptionType[];
}) {
  const [isUpdating, setIsUpdating] = useState(false);
  const [isAddingSubscription, setIsAddingSubscription] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(user.image_url);
  const [isSubscriptionDialogOpen, setIsSubscriptionDialogOpen] = useState(false);
  const [currentStatus, setCurrentStatus] = useState(user.status);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [localUser, setLocalUser] = useState(user);
  const [localSubscriptions, setLocalSubscriptions] = useState(subscriptions);

  const router = useRouter();
  const { toast } = useToast();
  const supabase = createClient();
  
  const userForm = useForm<z.infer<typeof userSchema>>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      name: localUser.name,
      phone: localUser.phone,
      email: localUser.email || '',
      status: currentStatus,
      address: localUser.address || '',
      gender: localUser.gender || '',
      remarks: localUser.remarks || '',
    },
  });
  
  const subscriptionForm = useForm<z.infer<typeof subscriptionSchema>>({
    resolver: zodResolver(subscriptionSchema),
    defaultValues: {
      total_days: 30,
      session: 'morning',
    },
  });

  const subscriptionTotalDays = subscriptionForm.watch('total_days');
  const subscriptionStartDate = new Date();
  const calculatedEndDate = addDays(subscriptionStartDate, subscriptionTotalDays || 0);

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(part => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (file) {
      // Validate image
      const validation = validateImageFile(file);
      if (!validation.valid) {
        toast({
          title: "Invalid image",
          description: validation.error,
          variant: "destructive",
        });
        return;
      }

      try {
        // Compress image
        const compressedBlob = await compressImage(file);
        const compressedFile = blobToFile(compressedBlob, file);

        // Create a preview URL
        const previewUrl = URL.createObjectURL(compressedFile);
        setImagePreview(previewUrl);

        // Upload image to Supabase
        const fileExt = compressedFile.name.split('.').pop();
        const fileName = `${localUser.id}-${Date.now()}.${fileExt}`;
        const filePath = `profiles/${fileName}`;

        const { error: uploadError } = await supabase
          .storage
          .from(MEMBER_PHOTO_BUCKET)
          .upload(filePath, compressedFile, {
            upsert: false,
            cacheControl: '31536000'
          });

        if (uploadError) throw uploadError;

        // Get the public URL
        const { data: { publicUrl } } = supabase
          .storage
          .from(MEMBER_PHOTO_BUCKET)
          .getPublicUrl(filePath);

        // Update the user with the new image URL
        const { error: imageUpdateError } = await supabase
          .from('users')
          .update({ image_url: publicUrl })
          .eq('id', localUser.id);

        if (imageUpdateError) throw imageUpdateError;

        // Remove the replaced photo so it isn't left publicly reachable.
        // Best effort: the new photo is already saved.
        const previousPhotoPath = storagePathFromPublicUrl(localUser.image_url, MEMBER_PHOTO_BUCKET);
        if (previousPhotoPath && previousPhotoPath !== filePath) {
          const { error: removeError } = await supabase.storage
            .from(MEMBER_PHOTO_BUCKET)
            .remove([previousPhotoPath]);
          if (removeError) console.error('Error removing previous photo:', removeError);
        }

        // Optimistic update
        setLocalUser({ ...localUser, image_url: publicUrl });

        // Cleanup preview URL
        URL.revokeObjectURL(previewUrl);

        toast({
          title: "Image uploaded",
          description: "Profile picture has been updated successfully.",
        });
      } catch (error) {
        console.error('Error uploading image:', error);
        toast({
          title: "Error uploading image",
          description: "There was a problem uploading the profile picture.",
          variant: "destructive",
        });
      }
    }
  };

  // Update the handleStatusChange function
  const handleStatusChange = (newStatus: boolean) => {
    setCurrentStatus(newStatus);
    userForm.setValue('status', newStatus, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true
    });
  };

  const onUserSubmit = async (values: z.infer<typeof userSchema>) => {
    try {
      setIsUpdating(true);

      // Optimistic update
      const previousUser = { ...localUser };
      setLocalUser({
        ...localUser,
        name: values.name,
        phone: values.phone,
        email: values.email || null,
        address: values.address || null,
        gender: values.gender || null,
        status: values.status,
        remarks: values.remarks || null,
      });

      const { error: updateError } = await supabase
        .from('users')
        .update({
          name: values.name,
          phone: values.phone,
          email: values.email || null,
          address: values.address || null,
          gender: values.gender || null,
          status: values.status,
          remarks: values.remarks || null,
        })
        .eq('id', localUser.id);

      if (updateError) {
        // Revert on error
        setLocalUser(previousUser);
        throw updateError;
      }

      toast({
        title: "Profile updated",
        description: "Member information has been updated successfully.",
      });
    } catch (error) {
      console.error('Error updating profile:', error);
      toast({
        title: "Error updating profile",
        description: "There was a problem updating the member information.",
        variant: "destructive",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const onSubscriptionSubmit = async (values: z.infer<typeof subscriptionSchema>) => {
    try {
      setIsAddingSubscription(true);

      // Dates are the gym's calendar days so they match the dashboard's "today".
      const formattedStartDate = gymDateKey();
      const formattedEndDate = addDaysToDateKey(formattedStartDate, values.total_days);

      // Optimistic update
      const previousSubscriptions = [...localSubscriptions];
      const previousStatus = localUser.status;

      const newSubscription = {
        id: `temp-${Date.now()}`,
        created_at: formattedStartDate,
        total_days: values.total_days,
        expiration_date: formattedEndDate,
        session: values.session as 'morning' | 'afternoon' | 'night',
      };

      setLocalSubscriptions([newSubscription, ...localSubscriptions]);
      if (!localUser.status) {
        setCurrentStatus(true);
        setLocalUser({ ...localUser, status: true });
      }

      const { error, data } = await supabase
        .from('subscriptions')
        .insert({
          user_id: localUser.id,
          created_at: formattedStartDate,
          payment_date: formattedStartDate,
          expiration_date: formattedEndDate,
          total_days: values.total_days,
          session: values.session,
        })
        .select()
        .single();

      if (error) {
        // Revert on error
        setLocalSubscriptions(previousSubscriptions);
        setCurrentStatus(previousStatus);
        setLocalUser({ ...localUser, status: previousStatus });
        throw error;
      }

      // Update with real data
      setLocalSubscriptions([data, ...previousSubscriptions]);

      // A paid subscription activates the member. Persist it so the profile
      // and dashboard agree after a reload.
      if (!previousStatus) {
        const { error: statusError } = await supabase
          .from('users')
          .update({ status: true })
          .eq('id', localUser.id);

        if (statusError) {
          console.error('Error activating member:', statusError);
          setCurrentStatus(previousStatus);
          setLocalUser({ ...localUser, status: previousStatus });
          toast({
            title: "Subscription added, member still inactive",
            description: "The subscription was saved, but the member could not be marked active. Use the status toggle to activate them.",
            variant: "destructive",
          });
          subscriptionForm.reset({ total_days: 30, session: 'morning' });
          setIsSubscriptionDialogOpen(false);
          return;
        }

        // Keep the profile form in step so a later save doesn't revert it.
        userForm.setValue('status', true);
      }

      toast({
        title: "Subscription added",
        description: "The subscription has been added successfully.",
      });

      subscriptionForm.reset({
        total_days: 30,
        session: 'morning',
      });

      setIsSubscriptionDialogOpen(false);
    } catch (error) {
      console.error('Error adding subscription:', error);
      toast({
        title: "Error adding subscription",
        description: "There was a problem adding the subscription.",
        variant: "destructive",
      });
    } finally {
      setIsAddingSubscription(false);
    }
  };

  // Delete handler
  const handleDeleteUser = async () => {
    try {
      setIsDeleting(true);
      // Delete user from Supabase
      const { error } = await supabase
        .from('users')
        .delete()
        .eq('id', localUser.id);

      if (error) throw error;

      // Remove the member's photo now that the record is gone. Best effort:
      // the deletion has already succeeded.
      const photoPath = storagePathFromPublicUrl(localUser.image_url, MEMBER_PHOTO_BUCKET);
      if (photoPath) {
        const { error: removeError } = await supabase.storage
          .from(MEMBER_PHOTO_BUCKET)
          .remove([photoPath]);
        if (removeError) console.error('Error removing member photo:', removeError);
      }

      toast({
        title: "Member deleted",
        description: "The member has been deleted successfully.",
      });

      // Redirect to dashboard
      router.push('/admin/dashboard');
    } catch (error) {
      console.error('Error deleting user:', error);
      toast({
        title: "Error deleting member",
        description: "There was a problem deleting the member.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setIsDeleteDialogOpen(false);
    }
  };

  // Add real-time subscription to status changes
  const resetUserForm = userForm.reset;
  useEffect(() => {
    const channel = supabase
      .channel('status_changes')
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${localUser.id}` },
        (payload) => {
          // Update local state with real-time changes. Fields the admin is
          // editing here keep their edits; everything else follows the
          // database, so a later save can't write stale values back.
          if (payload.new) {
            const updated = payload.new as UserType;
            setLocalUser(updated);
            setCurrentStatus(updated.status);
            resetUserForm(
              {
                name: updated.name,
                phone: updated.phone,
                email: updated.email || '',
                status: updated.status,
                address: updated.address || '',
                gender: updated.gender || '',
                remarks: updated.remarks || '',
              },
              { keepDirtyValues: true },
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [localUser.id, supabase, resetUserForm]);

  const getMemberStatus = () => {
    if (!currentStatus) {
      return localSubscriptions.length > 0 ? 
        { text: 'Inactive', variant: 'default' as const } : 
        { text: 'Inactive', variant: 'destructive' as const };
    }
    return { text: 'Active', variant: 'outline' as const };
  };

  const ImageModal = () => (
    <Dialog open={isImageModalOpen} onOpenChange={setIsImageModalOpen}>
      <DialogContent className="max-w-2xl p-0">
        <div className="relative aspect-square">
          {user.image_url ? (
            <>
              <Image
                src={imagePreview || user.image_url}
                alt={user.name}
                fill
                className="object-cover"
              />
              <div className="absolute bottom-4 right-4 flex gap-2">
                <label 
                  htmlFor="modal-image-upload"
                  className="bg-primary text-primary-foreground rounded-full p-2 cursor-pointer hover:bg-primary/90 transition-colors"
                >
                  <Upload className="h-4 w-4" />
                  <input
                    id="modal-image-upload"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageChange}
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-muted gap-4">
              <User className="h-32 w-32 text-muted-foreground/50" />
              <label 
                htmlFor="modal-image-upload"
                className="bg-primary text-primary-foreground px-4 py-2 rounded-md cursor-pointer hover:bg-primary/90 transition-colors flex items-center gap-2"
              >
                <Upload className="h-4 w-4" />
                Upload Image
                <input
                  id="modal-image-upload"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleImageChange}
                />
              </label>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/admin/dashboard">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <h1 className="text-2xl font-bold">Member Details</h1>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between">
            {/* <div className="flex items-center gap-4">
              <div className="relative">
                <Avatar 
                  className="h-16 w-16 relative cursor-pointer transition-transform hover:scale-105"
                  onClick={() => setIsImageModalOpen(true)}
                >
                  {localUser.image_url ? (
                    <AvatarImage
                      src={localUser.image_url}
                      alt={localUser.name}
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        const fallback = target.parentElement?.querySelector('.fallback') as HTMLDivElement;
                        if (fallback) fallback.style.display = 'flex';
                      }}
                    />
                  ) : (
                    <AvatarFallback className="text-lg">
                      {getInitials(localUser.name)}
                    </AvatarFallback>
                  )}
                </Avatar>
                <label 
                  htmlFor="profile-image" 
                  className="absolute -bottom-2 -right-2 p-1 bg-primary rounded-full cursor-pointer hover:bg-primary/90 transition-colors"
                >
                  <Upload className="h-3 w-3 text-primary-foreground" />
                  <input
                    id="profile-image"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageChange}
                  />
                </label>
              </div>
              <div>
                <CardTitle>{localUser.name}</CardTitle>
                <CardDescription>Member since {format(new Date(localUser.created_at), 'MMMM d, yyyy')}</CardDescription>
              </div>
            </div> */}
            <div className="flex items-center gap-4">
              <div className="relative">
                <Avatar 
                  className="h-16 w-16 relative cursor-pointer transition-transform hover:scale-105"
                  onClick={() => setIsImageModalOpen(true)}
                >
                  {localUser.image_url ? (
                    <AvatarImage
                      src={localUser.image_url}
                      alt={localUser.name}
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        const fallback = target.parentElement?.querySelector('.fallback') as HTMLDivElement;
                        if (fallback) fallback.style.display = 'flex';
                      }}
                    />
                  ) : (
                    <AvatarFallback className="text-lg">
                      {getInitials(localUser.name)}
                    </AvatarFallback>
                  )}
                </Avatar>
                <label 
                  htmlFor="profile-image" 
                  className="absolute -bottom-2 -right-2 p-1 bg-primary rounded-full cursor-pointer hover:bg-primary/90 transition-colors"
                >
                  <Upload className="h-3 w-3 text-primary-foreground" />
                  <input
                    id="profile-image"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageChange}
                  />
                </label>
              </div>
              <div>
                <CardTitle>{localUser.name}</CardTitle>
                <CardDescription>Member since {format(new Date(localUser.created_at), 'MMMM d, yyyy')}</CardDescription>
              </div>
            </div>
            {(() => {
              const status = getMemberStatus();
              return (
                <Badge variant={status.variant}>
                  {status.text}
                </Badge>
              );
            })()}
          </div>
        </CardHeader>
        
        <CardContent className="space-y-6">
          <Tabs defaultValue="details">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="details">Personal Details</TabsTrigger>
              <TabsTrigger value="subscriptions">Subscriptions ({localSubscriptions.length})</TabsTrigger>
            </TabsList>
            
            <TabsContent value="details" className="space-y-6 pt-4">
              <Form {...userForm}>
                <form onSubmit={userForm.handleSubmit(onUserSubmit)} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <FormField
                      control={userForm.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Full Name</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <FormField
                      control={userForm.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Phone Number</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <FormField
                      control={userForm.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email Address (Optional)</FormLabel>
                          <FormControl>
                            <Input {...field} type="email" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <FormField
                      control={userForm.control}
                      name="address"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Address (Optional)</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={userForm.control}
                      name="gender"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Gender (Optional)</FormLabel>
                          <Select onValueChange={field.onChange} defaultValue={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select gender" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="male">Male</SelectItem>
                              <SelectItem value="female">Female</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <div className="space-y-2">
                      <FormLabel>Member ID</FormLabel>
                      <Input 
                        value={formatMemberId(user.member_id)}
                        disabled 
                        className="bg-muted/50"
                      />
                    </div>
                    
                    <FormField
                      control={userForm.control}
                      name="remarks"
                      render={({ field }) => (
                        <FormItem className="md:col-span-2">
                          <FormLabel>Remarks (Optional)</FormLabel>
                          <FormControl>
                            <Textarea {...field} rows={3} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <FormField
                        control={userForm.control}
                        name="status"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center space-x-2 space-y-0">
                            <FormControl>
                              <MemberStatusToggle
                                userId={localUser.id}
                                isActive={field.value}
                                latestSubscription={localSubscriptions[0]}
                                onStatusChangeAction={handleStatusChange}
                              />
                            </FormControl>
                            <FormLabel>Active Member</FormLabel>
                          </FormItem>
                        )}
                      />
                    </div>
                    
                    <Button type="submit" disabled={isUpdating}>
                      {isUpdating ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        'Save Changes'
                      )}
                    </Button>
                  </div>
                </form>
              </Form>
            </TabsContent>
            
            <TabsContent value="subscriptions" className="space-y-6 pt-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Subscription History</h3>
                <Dialog open={isSubscriptionDialogOpen} onOpenChange={setIsSubscriptionDialogOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm">
                      <Plus className="h-4 w-4 mr-1" />
                      Add Subscription
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add New Subscription</DialogTitle>
                      <DialogDescription>
                        Enter the total subscription days and session time. The start date is today and the end date is calculated automatically.
                      </DialogDescription>
                    </DialogHeader>
                    
                    <Form {...subscriptionForm}>
                      <form onSubmit={subscriptionForm.handleSubmit(onSubscriptionSubmit)} className="space-y-4">
                        <div className="grid gap-4">
                          <div className="space-y-2">
                            <Label>Start Date</Label>
                            <Input
                              value={format(subscriptionStartDate, 'PPP')}
                              disabled
                              readOnly
                              className="bg-muted/50"
                            />
                          </div>

                          <FormField
                            control={subscriptionForm.control}
                            name="total_days"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Total Days</FormLabel>
                                <FormControl>
                                  <Input
                                    type="number"
                                    min={1}
                                    {...field}
                                    value={field.value}
                                    onChange={(e) => field.onChange(Number(e.target.value))}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={subscriptionForm.control}
                            name="session"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Session Time</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                  <FormControl>
                                    <SelectTrigger>
                                      <SelectValue placeholder="Select session time" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="morning">Morning</SelectItem>
                                    <SelectItem value="afternoon">Afternoon</SelectItem>
                                    <SelectItem value="night">Night</SelectItem>
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <div className="space-y-2">
                            <Label>End Date</Label>
                            <Input
                              value={format(calculatedEndDate, 'PPP')}
                              disabled
                              readOnly
                              className="bg-muted/50"
                            />
                          </div>
                        </div>
                        
                        <DialogFooter>
                          <Button
                            type="submit"
                            disabled={isAddingSubscription || subscriptionTotalDays <= 0}
                          >
                            {isAddingSubscription ? (
                              <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Adding...
                              </>
                            ) : (
                              'Add Subscription'
                            )}
                          </Button>
                        </DialogFooter>
                      </form>
                    </Form>
                  </DialogContent>
                </Dialog>
              </div>
              
              {localSubscriptions.length === 0 ? (
                <div className="py-8 text-center border rounded-lg">
                  <User className="h-12 w-12 mx-auto text-muted-foreground/50" />
                  <h3 className="mt-2 text-lg font-medium">No subscriptions yet</h3>
                  <p className="text-sm text-muted-foreground">
                    Add a new subscription to track membership status
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {localSubscriptions.map((subscription) => {
                    const statusState = getSubscriptionStatus(subscription);
                    const today = new Date();
                    const expirationDate = new Date(subscription.expiration_date);
                    const remainingDays = Math.ceil((expirationDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

                    return (
                      <Card key={subscription.id}>
                        <CardContent className="p-4">
                          <div className="flex flex-col md:flex-row justify-between gap-4 md:items-center">
                            <div>
                              <div className="flex gap-2 items-center mb-1">
                                <Badge variant={statusState.variant}>
                                  {statusState.status}
                                </Badge>
                                <span className="text-sm text-muted-foreground">
                                  {statusState.daysText}
                                </span>
                                {/* <span className="text-sm text-muted-foreground ml-2">
                                  {`ID: ${subscription.id}`}
                                </span> */}
                              </div>
                              <div className="flex gap-6 mt-2">
                                <div>
                                  <Label className="text-xs text-muted-foreground">Start Date</Label>
                                  <p className="font-medium">
                                    {format(new Date(subscription.created_at), 'MMM d, yyyy')}
                                  </p>
                                </div>
                                <div>
                                  <Label className="text-xs text-muted-foreground">Days Left</Label>
                                  <p className="font-medium">
                                    {remainingDays <= 0 ? '0 days' : `${remainingDays} days`}
                                  </p>
                                </div>
                                <div>
                                  <Label className="text-xs text-muted-foreground">Session</Label>
                                  <p className="font-medium capitalize">
                                    {subscription.session ?? 'Not set'}
                                  </p>
                                </div>
                                <div>
                                  <Label className="text-xs text-muted-foreground">Expires</Label>
                                  <p className="font-medium">
                                    {format(new Date(subscription.expiration_date), 'MMM d, yyyy')}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Delete Member Button & Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogTrigger asChild>
          <Button
            variant="destructive"
            className="w-full"
            onClick={() => setIsDeleteDialogOpen(true)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete Member
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Member</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this member? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteUser}
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageModal />
    </div>
  );
}
