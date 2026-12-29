'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { CollectionSection, WarrantyOption, CloudinaryAsset, ColorVariant, ProductType, AccessoryCategory, ACCESSORY_CATEGORY_LABELS } from '@/types';
import UploadProgressModal, { UploadProgressInfo } from '@/components/Admin/UploadProgressModal';
import { uploadSingleFileWithXHR } from '@/lib/uploadHelper';
import WinsorLoader from '@/components/WinsorLoader';

const EMPTY_ASSET: CloudinaryAsset = { url: '', publicId: '' };

const sanitizePriceInput = (raw: string): string => {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return '';
  const [intPart, ...rest] = cleaned.split('.');
  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  return rest.length > 0 ? `${normalizedInt || '0'}.${rest.join('').slice(0, 2)}` : normalizedInt;
};

const sanitizeQtyInput = (raw: string): number => {
  const digits = raw.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
  return digits ? Number(digits) : 0;
};

interface StagedGalleryItem {
  id: string;
  file: File | null;
  previewUrl: string;
  asset: CloudinaryAsset;
}

interface StagedColorVariant extends ColorVariant {
  file?: File | null;
  previewUrl?: string | null;
}

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingDescription, setGeneratingDescription] = useState(false);
  const [giftCategories, setGiftCategories] = useState<Array<{ _id: string; slug: string; label: string; emoji: string }>>([]);

  // Real Upload Telemetry State
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo>({
    isOpen: false,
    overallPercent: 0,
    currentFileName: '',
    currentIndex: 1,
    totalFiles: 1,
    loadedBytes: 0,
    totalBytes: 0,
    estimatedSecondsRemaining: null,
    uploadSpeedBytesPerSec: null,
    stage: 'uploading',
    statusMessage: '',
  });

  // Staged Media States for Zero-Delay Local Previews
  const [thumbnailItem, setThumbnailItem] = useState<{ file: File | null; previewUrl: string | null; asset: CloudinaryAsset }>({
    file: null,
    previewUrl: null,
    asset: EMPTY_ASSET,
  });

  const [galleryItems, setGalleryItems] = useState<StagedGalleryItem[]>([]);

  const [videoItem, setVideoItem] = useState<{ file: File | null; previewUrl: string | null; asset: CloudinaryAsset }>({
    file: null,
    previewUrl: null,
    asset: EMPTY_ASSET,
  });

  const [targetGender, setTargetGender] = useState<'Gents' | 'Ladies' | 'Unisex'>('Gents');
  const [formData, setFormData] = useState({
    productType: 'watch' as ProductType,
    accessoryCategory: 'belts' as AccessoryCategory,
    title: '',
    brand: 'Winsor' as const,
    modelNo: '',
    watchShape: 'Round',
    price: '',
    description: '',
    warranty: '1_year' as WarrantyOption,
    specifications: {} as Record<string, string>,
    colorVariants: [] as StagedColorVariant[],
    collectionSections: [] as CollectionSection[],
    giftCategories: [] as string[],
    isActive: false,
    isSoldOut: false,
    showOnHome: false,
    showOnGiftHome: false,
    stickerEnabled: false,
    stickerText: '',
  });

  const [specKey, setSpecKey] = useState('');
  const [specValue, setSpecValue] = useState('');

  const [checkingSpelling, setCheckingSpelling] = useState<Record<string, boolean>>({});
  const [spellCheckResult, setSpellCheckResult] = useState<{
    field: string;
    originalText: string;
    correctedText: string;
    errorDetails: string;
  } | null>(null);

  useEffect(() => {
    fetchGiftCategories();
    fetchProduct();
  }, [productId]);

  const fetchGiftCategories = async () => {
    try {
      const res = await fetch('/api/gift-categories');
      const data = await res.json();
      if (data.success) {
        setGiftCategories(data.data || []);
      }
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  const fetchProduct = async () => {
    try {
      const res = await fetch(`/api/products/${productId}`);
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Failed to fetch product');

      const product = data.data;

      // Populate staged assets from existing product data
      setThumbnailItem({
        file: null,
        previewUrl: null,
        asset: product.thumbnail || EMPTY_ASSET,
      });

      if (Array.isArray(product.images)) {
        setGalleryItems(
          product.images.map((img: CloudinaryAsset) => ({
            id: Math.random().toString(36).substring(2),
            file: null,
            previewUrl: img.url,
            asset: img,
          }))
        );
      }

      if (product.video) {
        setVideoItem({
          file: null,
          previewUrl: null,
          asset: product.video,
        });
      }

      // Populate targetGender
      const specs = product.specifications || {};
      let initialGender: 'Gents' | 'Ladies' | 'Unisex' = 'Gents';
      for (const k of Object.keys(specs)) {
        if (k.toLowerCase() === 'gender') {
          const val = specs[k].toLowerCase();
          if (val.includes('lady') || val.includes('women') || val.includes('ladies')) initialGender = 'Ladies';
          else if (val.includes('unisex')) initialGender = 'Unisex';
          else initialGender = 'Gents';
          break;
        }
      }
      setTargetGender(initialGender);

      const detectedAccessory = product.productType === 'accessory' || (Array.isArray(product.collectionSections) && product.collectionSections.includes('accessories'));
      const validCategories: AccessoryCategory[] = ['belts', 'wallets', 'cardholders', 'straps', 'essentials'];
      const detectedCategory: AccessoryCategory = validCategories.includes(product.accessoryCategory)
        ? product.accessoryCategory
        : 'belts';

      setFormData({
        productType: detectedAccessory ? 'accessory' : 'watch',
        accessoryCategory: detectedCategory,
        title: product.title || '',
        brand: product.brand || 'Winsor',
        modelNo: product.modelNo || '',
        watchShape: product.watchShape || (detectedAccessory ? '' : 'Round'),
        price: product.price !== undefined && product.price !== null && Number(product.price) > 0 ? String(product.price) : '',
        description: product.description || '',
        warranty: product.warranty || '1_year',
        specifications: product.specifications || {},
        colorVariants: (product.colorVariants || []).map((v: ColorVariant) => ({
          ...v,
          file: null,
          previewUrl: v.image?.url || null,
        })),
        collectionSections: product.collectionSections || [],
        giftCategories: product.giftCategories || [],
        isActive: product.isActive,
        isSoldOut: product.isSoldOut ?? false,
        showOnHome: Boolean(product.showOnHome),
        showOnGiftHome: Boolean(product.showOnGiftHome),
        stickerEnabled: product.stickerEnabled,
        stickerText: product.stickerText || '',
      });
    } catch (error: any) {
      console.error('Fetch error:', error);
      toast.error(error.message || 'Failed to load product');
      router.push('/admin/products');
    } finally {
      setLoading(false);
    }
  };

  const checkSpelling = async (fieldName: string, text: string) => {
    if (!text || !text.trim()) {
      toast.error('Field is empty');
      return;
    }
    setCheckingSpelling(prev => ({ ...prev, [fieldName]: true }));
    try {
      const res = await fetch('/api/admin/check-spelling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Request failed');

      if (data.warning) {
        toast.error(data.warning, { duration: 6000 });
        return;
      }

      if (data.errorsFound && data.correctedText.trim().toLowerCase() !== text.trim().toLowerCase()) {
        setSpellCheckResult({
          field: fieldName,
          originalText: text,
          correctedText: data.correctedText,
          errorDetails: data.errorDetails || 'Detected spelling/grammar mistypes.'
        });
      } else {
        toast.success('No spelling errors detected!');
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Failed to run AI spell check');
    } finally {
      setCheckingSpelling(prev => ({ ...prev, [fieldName]: false }));
    }
  };

  const handleApplySpelling = (field: string, val: string) => {
    setFormData(prev => ({ ...prev, [field]: val }));
    toast.success('Spelling correction applied!');
  };

  // ✅ AI description generation
  const generateDescription = async () => {
    if (!formData.title?.trim() || !formData.modelNo?.trim()) {
      toast.error('Please enter product title and model number first');
      return;
    }

    setGeneratingDescription(true);
    try {
      const res = await fetch('/api/generate-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productType: (formData.productType === 'accessory' || formData.collectionSections.includes('accessories')) ? 'accessory' : 'watch',
          accessoryCategory: ACCESSORY_CATEGORY_LABELS[formData.accessoryCategory] || formData.accessoryCategory,
          title: formData.title,
          modelNo: formData.modelNo,
          watchShape: formData.watchShape,
          price: Number(formData.price) || 0,
          warranty: formData.warranty,
          specifications: formData.specifications,
          targetGender: targetGender,
          colorVariants: formData.colorVariants.map(c => c.colorName).filter(Boolean),
          collectionSections: formData.collectionSections,
          giftCategories: formData.giftCategories,
          thumbnailUrl: thumbnailItem.previewUrl || thumbnailItem.asset.url || '',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate description');

      if (data.warning) {
        toast.error(data.warning);
      } else if (data.cached) {
        toast.success('Using cached description');
      } else {
        toast.success('Description generated successfully!');
      }

      setFormData(prev => ({ ...prev, description: data.description }));
    } catch (error: any) {
      console.error('AI Generation error:', error);
      toast.error(error.message || 'Failed to generate description');
    } finally {
      setGeneratingDescription(false);
    }
  };

  // ── Instant Local File Selection Handlers ────────────────────────────────
  const handleThumbnailSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (thumbnailItem.previewUrl && thumbnailItem.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(thumbnailItem.previewUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    setThumbnailItem({ file, previewUrl, asset: EMPTY_ASSET });
    e.target.value = '';
  };

  const removeThumbnail = () => {
    if (thumbnailItem.previewUrl && thumbnailItem.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(thumbnailItem.previewUrl);
    }
    setThumbnailItem({ file: null, previewUrl: null, asset: EMPTY_ASSET });
  };

  const handleGallerySelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const availableSlots = 6 - galleryItems.length;
    if (availableSlots <= 0) {
      toast.error('Maximum 6 gallery images allowed');
      return;
    }
    const filesToAdd = files.slice(0, availableSlots);
    const newItems: StagedGalleryItem[] = filesToAdd.map(file => ({
      id: Math.random().toString(36).substring(2),
      file,
      previewUrl: URL.createObjectURL(file),
      asset: EMPTY_ASSET,
    }));
    setGalleryItems(prev => [...prev, ...newItems]);
    e.target.value = '';
  };

  const removeGalleryItem = (id: string) => {
    setGalleryItems(prev => {
      const target = prev.find(item => item.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter(item => item.id !== id);
    });
  };

  const handleVideoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (videoItem.previewUrl && videoItem.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoItem.previewUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    setVideoItem({ file, previewUrl, asset: EMPTY_ASSET });
    e.target.value = '';
  };

  const removeVideo = () => {
    if (videoItem.previewUrl && videoItem.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoItem.previewUrl);
    }
    setVideoItem({ file: null, previewUrl: null, asset: EMPTY_ASSET });
  };

  const handleVariantImageSelect = (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormData(prev => ({
      ...prev,
      colorVariants: prev.colorVariants.map((v, i) => {
        if (i === idx) {
          if (v.previewUrl && v.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(v.previewUrl);
          }
          return {
            ...v,
            file,
            previewUrl: URL.createObjectURL(file),
            image: undefined,
          };
        }
        return v;
      })
    }));
    e.target.value = '';
  };

  const removeVariantImage = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      colorVariants: prev.colorVariants.map((v, i) => {
        if (i === idx) {
          if (v.previewUrl && v.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(v.previewUrl);
          }
          return {
            ...v,
            file: null,
            previewUrl: null,
            image: undefined,
          };
        }
        return v;
      })
    }));
  };

  // ── Color Variants and Specs Helpers ─────────────────────────────────────
  const addColorVariant = () => {
    if (formData.colorVariants.length >= 10) {
      toast.error('Maximum 10 color variants allowed');
      return;
    }
    const newVariant: StagedColorVariant = {
      colorName: '',
      colorHex: '',
      qty: 0,
      inStock: false,
      file: null,
      previewUrl: null,
      image: undefined,
    };
    setFormData(prev => ({ ...prev, colorVariants: [...prev.colorVariants, newVariant] }));
  };

  const updateColorVariant = (index: number, field: keyof ColorVariant, value: any) => {
    setFormData(prev => ({
      ...prev,
      colorVariants: prev.colorVariants.map((variant, i) =>
        i === index ? { ...variant, [field]: value, inStock: field === 'qty' ? (value as number) > 0 : variant.inStock } : variant
      ),
    }));
  };

  const removeColorVariant = (index: number) => {
    setFormData(prev => ({
      ...prev,
      colorVariants: prev.colorVariants.filter((_, i) => i !== index)
    }));
  };

  const addSpecification = () => {
    if (specKey && specValue) {
      setFormData(prev => ({ ...prev, specifications: { ...prev.specifications, [specKey]: specValue } }));
      setSpecKey('');
      setSpecValue('');
    }
  };

  const removeSpecification = (key: string) => {
    setFormData(prev => {
      const newSpecs = { ...prev.specifications };
      delete newSpecs[key];
      return { ...prev, specifications: newSpecs };
    });
  };

  const getTotalStock = () => formData.colorVariants.reduce((sum, v) => sum + (Number(v.qty) || 0), 0);

  const toggleCollectionSection = (section: CollectionSection) => {
    setFormData(prev => {
      const sections = prev.collectionSections;
      const updated = sections.includes(section) ? sections.filter(s => s !== section) : [...sections, section];
      return { ...prev, collectionSections: updated };
    });
  };

  const toggleGiftCategory = (slug: string) => {
    setFormData(prev => {
      const categories = prev.giftCategories;
      const updated = categories.includes(slug) ? categories.filter(c => c !== slug) : [...categories, slug];
      // If at least one gift category is selected, default to true unless explicitly toggled
      const showOnGiftHome = updated.length === 0 ? false : (prev.showOnGiftHome ?? true);
      return { ...prev, giftCategories: updated, showOnGiftHome };
    });
  };

  // ── Form Submit: Real XHR Telemetry Progress Upload & Database Update ────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsedPrice = Number(formData.price);
    if (!formData.title?.trim() || !formData.modelNo?.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      toast.error('Please fill in all required fields with a valid price');
      return;
    }
    if (!thumbnailItem.file && !thumbnailItem.asset.url) {
      toast.error('Please select a thumbnail image');
      return;
    }
    if (formData.colorVariants.length === 0) {
      toast.error('Please add at least one color variant');
      return;
    }

    // 1. Gather all pending new files
    interface PendingTask {
      file: File;
      type: 'thumbnail' | 'gallery' | 'colorImage' | 'video';
      applyResult: (asset: CloudinaryAsset) => void;
    }

    const tasks: PendingTask[] = [];

    let finalThumbnail: CloudinaryAsset = thumbnailItem.asset;
    if (thumbnailItem.file) {
      tasks.push({
        file: thumbnailItem.file,
        type: 'thumbnail',
        applyResult: (asset) => { finalThumbnail = asset; }
      });
    }

    const finalGallery: CloudinaryAsset[] = galleryItems.map(g => g.asset);
    galleryItems.forEach((item, idx) => {
      if (item.file) {
        tasks.push({
          file: item.file,
          type: 'gallery',
          applyResult: (asset) => { finalGallery[idx] = asset; }
        });
      }
    });

    let finalVideo: CloudinaryAsset | undefined = videoItem.asset.url ? videoItem.asset : undefined;
    if (videoItem.file) {
      tasks.push({
        file: videoItem.file,
        type: 'video',
        applyResult: (asset) => { finalVideo = asset; }
      });
    }

    const finalVariants = formData.colorVariants.map(v => ({ ...v }));
    formData.colorVariants.forEach((v, idx) => {
      if (v.file) {
        tasks.push({
          file: v.file,
          type: 'colorImage',
          applyResult: (asset) => { finalVariants[idx].image = asset; }
        });
      }
    });

    setSaving(true);

    try {
      // 2. Perform uploads with stage-aware telemetry progress and countdown
      if (tasks.length > 0) {
        const totalBytes = tasks.reduce((sum, t) => sum + t.file.size, 0);
        let completedPreviousBytes = 0;
        const uploadStartTime = Date.now();

        setUploadProgress({
          isOpen: true,
          overallPercent: 2,
          currentFileName: tasks[0].file.name,
          currentIndex: 1,
          totalFiles: tasks.length,
          loadedBytes: 0,
          totalBytes,
          estimatedSecondsRemaining: Math.max(3, Math.ceil(totalBytes / 300000) + tasks.length),
          uploadSpeedBytesPerSec: 0,
          stage: 'uploading',
          statusMessage: `Uploading file 1 of ${tasks.length}: ${tasks[0].file.name}`,
        });

        for (let i = 0; i < tasks.length; i++) {
          const task = tasks[i];

          setUploadProgress(prev => ({
            ...prev,
            currentFileName: task.file.name,
            currentIndex: i + 1,
            stage: 'uploading',
            statusMessage: `Uploading file ${i + 1} of ${tasks.length}: ${task.file.name}`,
          }));

          const asset = await uploadSingleFileWithXHR(
            task.file,
            task.type,
            (fileLoadedBytes) => {
              const currentTotal = completedPreviousBytes + Math.min(fileLoadedBytes, task.file.size);
              // Byte upload covers 0% to 75% of overall process
              const byteFraction = totalBytes > 0 ? currentTotal / totalBytes : 0;
              const bytePct = Math.min(75, Math.max(2, Math.round(byteFraction * 75)));

              // Calculate transfer speed and countdown
              const elapsedSecs = Math.max(0.2, (Date.now() - uploadStartTime) / 1000);
              const speed = currentTotal / elapsedSecs;
              const remainingBytes = Math.max(0, totalBytes - currentTotal);
              const remainingSecs = speed > 1024 ? remainingBytes / speed : 0;
              const totalEstSecs = Math.max(1, Math.ceil(remainingSecs + (tasks.length - i) * 0.8 + 1));

              setUploadProgress(prev => ({
                ...prev,
                loadedBytes: currentTotal,
                overallPercent: bytePct,
                uploadSpeedBytesPerSec: speed,
                estimatedSecondsRemaining: totalEstSecs,
                stage: 'uploading',
                statusMessage: `Uploading file ${i + 1} of ${tasks.length}: ${task.file.name}`,
              }));
            }
          );

          task.applyResult(asset);
          completedPreviousBytes += task.file.size;

          // File completed on cloud storage — stage: processing (75% to 92%)
          const cloudProcessedPct = 75 + Math.round(((i + 1) / tasks.length) * 17);
          const remainingTasks = tasks.length - (i + 1);
          setUploadProgress(prev => ({
            ...prev,
            loadedBytes: completedPreviousBytes,
            overallPercent: cloudProcessedPct,
            stage: remainingTasks > 0 ? 'processing' : 'saving',
            statusMessage: remainingTasks > 0
              ? `Optimized ${i + 1} of ${tasks.length} cloud assets...`
              : 'Cloud assets optimized. Updating database listing...',
            estimatedSecondsRemaining: Math.max(1, Math.ceil(remainingTasks * 0.8 + 1)),
          }));
        }

        // Advance to database saving stage (94%)
        setUploadProgress(prev => ({
          ...prev,
          loadedBytes: totalBytes,
          overallPercent: 94,
          stage: 'saving',
          statusMessage: 'Saving updated product details to database...',
          estimatedSecondsRemaining: 1,
        }));
      } else {
        // Fast modal for database update when only text fields changed
        setUploadProgress({
          isOpen: true,
          overallPercent: 88,
          currentFileName: '',
          currentIndex: 1,
          totalFiles: 0,
          loadedBytes: 0,
          totalBytes: 0,
          stage: 'saving',
          statusMessage: 'Updating product details in database...',
          estimatedSecondsRemaining: 1,
          uploadSpeedBytesPerSec: 0,
        });
      }

      // 3. Submit updated payload to API
      const hasStock = finalVariants.some(v => Number(v.qty) >= 2 || Number(v.qty) > 0);
      const editingAccessory = formData.productType === 'accessory' || formData.collectionSections.includes('accessories');
      const finalSpecs: Record<string, string> = {
        ...formData.specifications,
        Gender: targetGender,
      };
      if (editingAccessory) {
        finalSpecs['Accessory Type'] = ACCESSORY_CATEGORY_LABELS[formData.accessoryCategory] || formData.accessoryCategory;
      }
      const payload = {
        ...formData,
        price: parsedPrice,
        productType: editingAccessory ? 'accessory' : 'watch',
        accessoryCategory: editingAccessory ? formData.accessoryCategory : '',
        watchShape: editingAccessory ? '' : (formData.watchShape || 'Round'),
        collectionSections: editingAccessory
          ? Array.from(new Set<CollectionSection>(['accessories', ...formData.collectionSections]))
          : formData.collectionSections.filter(s => s !== 'accessories'),
        isSoldOut: hasStock ? formData.isSoldOut : true,
        specifications: finalSpecs,
        thumbnail: finalThumbnail,
        images: finalGallery.filter(img => img && img.url),
        video: (finalVideo && finalVideo.url) ? finalVideo : undefined,
        colorVariants: finalVariants.map(v => ({
          colorName: v.colorName,
          colorHex: v.colorHex || '',
          qty: v.qty,
          inStock: v.qty > 0,
          image: (v.image && v.image.url) ? v.image : undefined
        }))
      };

      const res = await fetch(`/api/products/${productId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update product');

      // 4. Hit 100% and show complete
      const isPending = data.pending === true;
      setUploadProgress(prev => ({
        ...prev,
        overallPercent: 100,
        stage: 'complete',
        statusMessage: isPending
          ? 'Submitted for admin approval! Edits will go live once approved.'
          : 'Product updated successfully!',
        estimatedSecondsRemaining: 0,
      }));

      await new Promise(r => setTimeout(r, 650));

      if (isPending) {
        toast.success('Edits submitted for admin approval! They will go live once approved.', { duration: 5000 });
      } else {
        toast.success('Product updated successfully!');
      }
      router.push('/admin/products');
    } catch (error: any) {
      console.error('Update error:', error);
      toast.error(error.message || 'Failed to update product');
    } finally {
      setUploadProgress(prev => ({ ...prev, isOpen: false }));
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <WinsorLoader label="Loading Timepiece Details…" />
      </div>
    );
  }

  const isAccessory = formData.productType === 'accessory' || formData.collectionSections.includes('accessories');

  return (
    <div className="space-y-6">
      {/* Upload Progress Modal Popup */}
      <UploadProgressModal info={uploadProgress} />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#1a1209]">
            {isAccessory ? 'Edit Accessory' : 'Edit Watch'}
          </h1>
          <p className="font-['Jost'] text-[#1a1209]/60 mt-1">
            {isAccessory ? 'Update accessory details, category & inventory' : 'Update luxury timepiece information'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-4 py-2 text-[#1a1209] hover:bg-[#1a1209]/5 rounded-lg font-['Jost'] transition-colors"
        >
          ← Back to Products
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Information */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <h3 className="font-['Jost'] font-semibold text-[#1a1209] mb-4">Basic Information</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70">
                  Product Title *
                </label>
                {formData.title.trim() && (
                  <button
                    type="button"
                    onClick={() => checkSpelling('title', formData.title)}
                    disabled={checkingSpelling['title']}
                    className="text-[10px] text-[#8B6914] hover:text-[#1a1209] transition font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {checkingSpelling['title'] ? 'Checking...' : (
                      <span className="inline-flex items-center gap-1">
                        <svg className="w-3 h-3 text-[#8B6914]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.286L13 21l-2.286-6.857L5 12l5.714-2.286L13 3z" />
                        </svg>
                        AI Check
                      </span>
                    )}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                placeholder="e.g., Classic Chronograph Gold"
                required
                className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                Model Number *
              </label>
              <input
                type="text"
                value={formData.modelNo}
                onChange={(e) => setFormData(prev => ({ ...prev, modelNo: e.target.value }))}
                placeholder="e.g., WS:2019"
                required
                className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
              />
            </div>

            {isAccessory ? (
              <div>
                <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                  Accessory Category *
                </label>
                <select
                  value={formData.accessoryCategory}
                  onChange={(e) => setFormData(prev => ({ ...prev, accessoryCategory: e.target.value as AccessoryCategory }))}
                  required
                  className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
                >
                  <option value="belts">Belts</option>
                  <option value="wallets">Wallets</option>
                  <option value="cardholders">Cardholders</option>
                  <option value="straps">Watch Straps &amp; Care</option>
                  <option value="essentials">Essentials &amp; Others</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                  Watch Shape *
                </label>
                <select
                  value={formData.watchShape}
                  onChange={(e) => setFormData(prev => ({ ...prev, watchShape: e.target.value }))}
                  required
                  className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
                >
                  <option value="Round">Round</option>
                  <option value="Square">Square</option>
                  <option value="Oval">Oval</option>
                  <option value="Rectangular">Rectangular</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                Price (LKR) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={formData.price}
                onChange={(e) => setFormData(prev => ({ ...prev, price: sanitizePriceInput(e.target.value) }))}
                placeholder="e.g. 25000"
                required
                className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                Warranty
              </label>
              <select
                value={formData.warranty}
                onChange={(e) => setFormData(prev => ({ ...prev, warranty: e.target.value as WarrantyOption }))}
                className="w-full px-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm"
              >
                <option value="no_warranty">No Warranty</option>
                <option value="3_months">3 Months</option>
                <option value="6_months">6 Months</option>
                <option value="1_year">1 Year</option>
              </select>
            </div>
          </div>
        </div>

        {/* Images & Video */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <h3 className="font-['Jost'] font-semibold text-[#1a1209] mb-4">Product Media</h3>
          <div className="space-y-6">
            {/* Thumbnail */}
            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">Thumbnail Image *</label>
              <div className="flex items-center gap-4">
                {(thumbnailItem.previewUrl || thumbnailItem.asset.url) ? (
                  <div className="relative w-32 h-32 rounded-lg overflow-hidden border border-[#1a1209]/10">
                    <img src={thumbnailItem.previewUrl || thumbnailItem.asset.url} alt="Thumbnail" className="w-full h-full object-cover" />
                    <button type="button" onClick={removeThumbnail} className="absolute top-1 right-1 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 font-bold text-sm">×</button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center w-32 h-32 border-2 border-dashed border-[#1a1209]/20 rounded-lg cursor-pointer hover:border-[#8B6914] transition-colors bg-[#fbf9f4]">
                    <svg className="w-8 h-8 text-[#1a1209]/40 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                    <span className="text-xs text-[#1a1209]/60 font-medium">Select Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleThumbnailSelect}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Gallery */}
            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                Gallery Images (Max 6)
              </label>
              <div className="flex gap-4 flex-wrap">
                {galleryItems.map((item) => (
                  <div key={item.id} className="relative w-24 h-24 rounded-lg overflow-hidden border border-[#1a1209]/10">
                    <img src={item.previewUrl || item.asset.url} alt="Gallery" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeGalleryItem(item.id)}
                      className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 text-sm font-bold"
                    >
                      ×
                    </button>
                  </div>
                ))}
                {galleryItems.length < 6 && (
                  <label className="flex flex-col items-center justify-center w-24 h-24 border-2 border-dashed border-[#1a1209]/20 rounded-lg cursor-pointer hover:border-[#8B6914] transition-colors bg-[#fbf9f4]">
                    <svg className="w-6 h-6 text-[#1a1209]/40 mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                    <span className="text-xs text-[#1a1209]/60 font-medium">Add Images</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleGallerySelect}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
              <p className="text-xs text-[#1a1209]/50 mt-1">Select files to preview instantly. Files will upload upon clicking Update Product.</p>
            </div>

            {/* Video (Optional) */}
            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">Product Video (Optional)</label>
              <div className="flex items-center gap-4">
                {(videoItem.previewUrl || videoItem.asset.url) ? (
                  <div className="relative w-48 h-32 rounded-lg overflow-hidden border border-[#1a1209]/10">
                    <video src={videoItem.previewUrl || videoItem.asset.url} controls className="w-full h-full object-cover" />
                    <button type="button" onClick={removeVideo} className="absolute top-1 right-1 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 font-bold text-sm">×</button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center w-48 h-32 border-2 border-dashed border-[#1a1209]/20 rounded-lg cursor-pointer hover:border-[#8B6914] transition-colors bg-[#fbf9f4]">
                    <svg className="w-8 h-8 text-[#1a1209]/40 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                    <span className="text-xs text-[#1a1209]/60 font-medium">Select Video</span>
                    <input
                      type="file"
                      accept="video/*"
                      onChange={handleVideoSelect}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Color Variants */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-['Jost'] font-semibold text-[#1a1209]">Color Variants</h3>
            <button
              type="button"
              onClick={addColorVariant}
              className="px-3 py-1.5 bg-[#8B6914] text-white text-sm rounded-lg hover:bg-[#6f5410] transition-colors font-medium"
            >
              + Add Variant
            </button>
          </div>

          <div className="space-y-4">
            {formData.colorVariants.map((variant, idx) => (
              <div key={idx} className="p-4 bg-[#faf7f0] rounded-lg border border-[#1a1209]/10">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Color Name */}
                  <div>
                    <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                      Color Name
                    </label>
                    <input
                      type="text"
                      value={variant.colorName}
                      onChange={(e) => updateColorVariant(idx, 'colorName', e.target.value)}
                      placeholder="e.g., Rose Gold"
                      className="w-full px-3 py-2 bg-white border border-[#1a1209]/15 rounded text-sm text-[#1a1209] placeholder-[#1a1209]/40"
                    />
                  </div>

                  {/* Swatch Image Upload */}
                  <div>
                    <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                      {isAccessory ? 'Variant Image' : 'watch Image'} <span className="text-[#8B6914]">(Displayed on product page)</span>
                    </label>
                    <div className="flex items-center gap-3">
                      {(variant.previewUrl || variant.image?.url) ? (
                        <div className="relative w-16 h-16 rounded-lg overflow-hidden border-2 border-[#8B6914]/40 shadow-sm">
                          <img src={variant.previewUrl || variant.image?.url} alt={variant.colorName} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeVariantImage(idx)}
                            className="absolute top-0.5 right-0.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 text-xs font-bold leading-none"
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center w-16 h-16 border-2 border-dashed border-[#8B6914]/40 rounded-lg cursor-pointer hover:border-[#8B6914] hover:bg-[#8B6914]/5 transition-colors bg-white">
                          <svg className="w-5 h-5 text-[#8B6914]/60 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                          <span className="text-[9px] text-[#8B6914]/80 font-semibold text-center leading-tight">Upload<br />{isAccessory ? 'photo' : 'watch'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleVariantImageSelect(idx, e)}
                            className="hidden"
                          />
                        </label>
                      )}
                      {(variant.previewUrl || variant.image?.url) && (
                        <span className="text-xs text-[#1a1209]/60 leading-snug">
                          {isAccessory ? 'Photo' : 'watch'} ready for <strong>{variant.colorName || 'this variant'}</strong>
                        </span>
                      )}
                      {!(variant.previewUrl || variant.image?.url) && (
                        <span className="text-xs text-[#1a1209]/40 leading-snug">
                          Upload a color {isAccessory ? 'variant' : 'watch'} photo — shown as a clickable thumbnail on the product page
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quantity + Remove */}
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
                        Quantity
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={variant.qty === 0 ? '' : String(variant.qty)}
                        onChange={(e) => updateColorVariant(idx, 'qty', sanitizeQtyInput(e.target.value))}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-white border border-[#1a1209]/15 rounded text-sm text-[#1a1209] placeholder-[#1a1209]/30"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => removeColorVariant(idx)}
                        className="px-3 py-2 text-red-600 hover:bg-red-50 rounded text-sm transition-colors font-medium"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {formData.colorVariants.length === 0 && (
              <p className="text-sm text-[#1a1209]/50 text-center py-4">No color variants added</p>
            )}
          </div>
        </div>

        {/* Categories & Sections */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <h3 className="font-['Jost'] font-semibold text-[#1a1209] mb-4">Categories & Classification</h3>

          {/* Target Audience / Gender Selection */}
          <div className="mb-6 pb-6 border-b border-[#1a1209]/10">
            <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-2">
              {isAccessory ? 'Target Audience *' : 'Watch Classification / Target Gender *'}
            </label>
            <p className="text-xs text-[#1a1209]/50 mb-3 font-['Jost']">
              {isAccessory
                ? 'Select whether this accessory is tailored for Men (Gents), Women (Ladies), or Both (Unisex).'
                : 'Select whether this watch is designed for Men (Gents), Women (Ladies), or Both (Unisex). This powers customer filtering on the website.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className={`flex items-center gap-3 p-3.5 rounded-lg border cursor-pointer transition-all ${targetGender === 'Gents'
                ? 'bg-[#8B6914]/10 border-[#8B6914] text-[#8B6914] font-semibold shadow-sm'
                : 'bg-[#faf7f0] border-[#1a1209]/15 text-[#1a1209]/70 hover:border-[#8B6914]/40'
                }`}>
                <input
                  type="radio"
                  name="targetGenderEdit"
                  value="Gents"
                  checked={targetGender === 'Gents'}
                  onChange={() => setTargetGender('Gents')}
                  className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 focus:ring-[#8B6914]"
                />
                <span className="text-sm font-['Jost'] font-medium">{isAccessory ? "Men's Accessory (Gents)" : "Men's Watch (Gents)"}</span>
              </label>

              <label className={`flex items-center gap-3 p-3.5 rounded-lg border cursor-pointer transition-all ${targetGender === 'Ladies'
                ? 'bg-[#8B6914]/10 border-[#8B6914] text-[#8B6914] font-semibold shadow-sm'
                : 'bg-[#faf7f0] border-[#1a1209]/15 text-[#1a1209]/70 hover:border-[#8B6914]/40'
                }`}>
                <input
                  type="radio"
                  name="targetGenderEdit"
                  value="Ladies"
                  checked={targetGender === 'Ladies'}
                  onChange={() => setTargetGender('Ladies')}
                  className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 focus:ring-[#8B6914]"
                />
                <span className="text-sm font-['Jost'] font-medium">{isAccessory ? "Women's Accessory (Ladies)" : "Women's Watch (Ladies)"}</span>
              </label>

              <label className={`flex items-center gap-3 p-3.5 rounded-lg border cursor-pointer transition-all ${targetGender === 'Unisex'
                ? 'bg-[#8B6914]/10 border-[#8B6914] text-[#8B6914] font-semibold shadow-sm'
                : 'bg-[#faf7f0] border-[#1a1209]/15 text-[#1a1209]/70 hover:border-[#8B6914]/40'
                }`}>
                <input
                  type="radio"
                  name="targetGenderEdit"
                  value="Unisex"
                  checked={targetGender === 'Unisex'}
                  onChange={() => setTargetGender('Unisex')}
                  className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 focus:ring-[#8B6914]"
                />
                <span className="text-sm font-['Jost'] font-medium">{isAccessory ? 'Unisex Accessory (Both)' : 'Unisex Watch (Both)'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-3">
                Collection Sections
              </label>
              <div className="space-y-2">
                {(['sports', 'new', 'luxury', 'limited', 'bestsellers', 'accessories'] as CollectionSection[]).map((section) => (
                  <label key={section} className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.collectionSections.includes(section)}
                      onChange={() => toggleCollectionSection(section)}
                      className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
                    />
                    <span className="text-sm font-['Jost'] font-medium text-[#1a1209] capitalize">{section}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold tracking-[0.2em] uppercase text-[#1a1209]/70 mb-3">
                Gift Categories
              </label>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {giftCategories.map((cat) => (
                  <label key={cat._id} className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.giftCategories.includes(cat.slug)}
                      onChange={() => toggleGiftCategory(cat.slug)}
                      className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
                    />
                    <span className="text-sm font-['Jost'] font-medium text-[#1a1209]">{cat.emoji} {cat.label}</span>
                  </label>
                ))}
              </div>
              {formData.giftCategories.length > 0 && (
                <div className="mt-3 p-3 bg-[#8B6914]/8 border border-[#8B6914]/30 rounded-lg">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.showOnGiftHome}
                      onChange={(e) => setFormData(prev => ({ ...prev, showOnGiftHome: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914] cursor-pointer"
                    />
                    <div>
                      <span className="text-xs font-['Jost'] font-semibold text-[#1a1209] block">
                        Show in &quot;Celebrate Moments with Elegance&quot; on Homepage
                      </span>
                      <p className="text-[11px] text-[#1a1209]/65 font-['Jost'] mt-0.5 leading-snug">
                        Display this watch in the homepage Celebrate Moments gift stage for selected occasions. If unchecked, it will only appear on the full /gifts catalogue page.
                      </p>
                    </div>
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Specifications */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-['Jost'] font-semibold text-[#1a1209]">Specifications</h3>
              <p className="text-xs text-[#1a1209]/50 mt-0.5">Add technical details such as case dimensions, materials, and water resistance</p>
            </div>
            {Object.keys(formData.specifications).length > 0 && (
              <span className="text-xs font-semibold px-2.5 py-1 bg-[#8B6914]/10 text-[#8B6914] rounded-full">
                {Object.keys(formData.specifications).length} custom spec{Object.keys(formData.specifications).length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {/* Quick suggestion chips */}
          <div className="mb-4">
            <span className="text-[11px] font-semibold text-[#1a1209]/60 uppercase tracking-wider block mb-2">Quick Suggestions:</span>
            <div className="flex flex-wrap gap-1.5">
              {(isAccessory
                ? ['Material', 'Dimensions', 'Size / Waist Fit', 'Buckle / Hardware', 'Finish', 'Compartments / Slots', 'Lining', 'Care Instructions']
                : ['Case Size', 'Case Material', 'Strap Material', 'Movement', 'Water Resistance', 'Glass Type', 'Dial Color']
              ).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setSpecKey(suggestion)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-all cursor-pointer ${specKey === suggestion
                    ? 'bg-[#8B6914] text-white border-[#8B6914]'
                    : 'bg-[#faf7f0] text-[#1a1209]/70 border-[#1a1209]/10 hover:border-[#8B6914]/40 hover:text-[#8B6914]'
                    }`}
                >
                  + {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mb-4">
            <input
              type="text"
              value={specKey}
              onChange={(e) => setSpecKey(e.target.value)}
              placeholder="Specification Name (e.g., Case Size)"
              className="flex-1 px-3 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-sm text-[#1a1209] placeholder-[#1a1209]/40 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition"
            />
            <input
              type="text"
              value={specValue}
              onChange={(e) => setSpecValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSpecification();
                }
              }}
              placeholder="Value (e.g., 40mm)"
              className="flex-1 px-3 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-sm text-[#1a1209] placeholder-[#1a1209]/40 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition"
            />
            <button
              type="button"
              onClick={addSpecification}
              className="px-5 py-2.5 bg-[#8B6914] text-white rounded-lg text-sm hover:bg-[#6f5410] font-medium transition-colors shadow-sm cursor-pointer whitespace-nowrap"
            >
              Add Spec
            </button>
          </div>

          {Object.keys(formData.specifications).length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Object.entries(formData.specifications).map(([key, value]) => (
                <div key={key} className="flex items-center justify-between p-3 bg-[#faf7f0] rounded-lg border border-[#1a1209]/10">
                  <div className="overflow-hidden">
                    <span className="font-semibold text-xs text-[#8B6914] uppercase tracking-wider block">{key}</span>
                    <span className="text-sm font-medium text-[#1a1209] truncate block">{value}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSpecification(key)}
                    className="text-red-500 hover:text-red-700 font-bold text-lg p-1 transition-colors cursor-pointer"
                    title={`Remove ${key}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#1a1209]/40 italic">No custom specifications added yet. Add attributes above to enrich the product page.</p>
          )}
        </div>

        {/* Product Description */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-['Jost'] font-semibold text-[#1a1209]">Product Description *</h3>
              <p className="text-xs text-[#1a1209]/50 mt-0.5">
                Click AI Generate to compose a luxury narrative using the colors, category, collections, and specifications filled above
              </p>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              {formData.description.trim() && (
                <button
                  type="button"
                  onClick={() => checkSpelling('description', formData.description)}
                  disabled={checkingSpelling['description']}
                  className="px-3 py-1.5 bg-[#1a1209]/5 hover:bg-[#1a1209]/10 text-[#1a1209] text-xs rounded-lg transition font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {checkingSpelling['description'] ? 'Checking...' : (
                    <span className="inline-flex items-center gap-1">
                      <svg className="w-3 h-3 text-[#8B6914]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.286L13 21l-2.286-6.857L5 12l5.714-2.286L13 3z" />
                      </svg>
                      AI Check
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={generateDescription}
                disabled={generatingDescription || !formData.title?.trim() || !formData.modelNo?.trim()}
                className="px-3.5 py-1.5 bg-gradient-to-r from-[#8B6914] to-[#a07d1a] text-white text-xs font-medium rounded-lg hover:from-[#6f5410] hover:to-[#8B6914] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 font-['Jost'] shadow-sm cursor-pointer whitespace-nowrap"
              >
                {generatingDescription ? (
                  <><svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>Generating...</>
                ) : (
                  <><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>AI Generate Description</>
                )}
              </button>
            </div>
          </div>
          <textarea
            value={formData.description}
            onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
            placeholder="Describe the product features, materials, and craftsmanship... or click 'AI Generate Description' to automatically compose a luxury narrative from all the details above..."
            required
            rows={8}
            className="w-full min-h-[180px] px-4 py-3 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition font-['Jost'] text-sm resize-y leading-relaxed"
          />
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 mt-1.5">
            <p className="text-xs text-[#1a1209]/40">Synthesizes color variants, category, collections, occasions, and specifications into fluid paragraphs</p>
            <span className="text-[11px] text-[#1a1209]/40 italic">Drag bottom-right corner ↘ to expand box size</span>
          </div>
        </div>

        {/* Display Settings */}
        <div className="bg-white rounded-xl border border-[#1a1209]/10 p-6">
          <h3 className="font-['Jost'] font-semibold text-[#1a1209] mb-4">Display Settings</h3>

          <div className="space-y-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
              />
              <span className="text-sm font-['Jost'] font-medium text-[#1a1209]">Active (Visible on website)</span>
            </label>

            <label className={`flex items-center gap-3 cursor-pointer p-3 rounded-lg border transition-all ${formData.isSoldOut ? 'bg-red-50 border-red-200' : 'bg-[#faf7f0] border-[#1a1209]/10'
              }`}>
              <input
                type="checkbox"
                checked={formData.isSoldOut}
                onChange={(e) => setFormData(prev => ({ ...prev, isSoldOut: e.target.checked }))}
                className="w-4 h-4 text-red-600 border-red-300 rounded focus:ring-red-600 cursor-pointer"
              />
              <div>
                <span className={`text-sm font-['Jost'] font-semibold ${formData.isSoldOut ? 'text-red-700' : 'text-[#1a1209]'
                  }`}>
                  {formData.isSoldOut ? 'SOLD OUT (Active)' : 'Sold Out Status (Turned Off)'}
                </span>
                <p className="text-xs text-[#1a1209]/60">
                  {formData.isSoldOut
                    ? 'Product is marked as Sold Out and cannot be purchased by customers'
                    : formData.colorVariants.some(v => Number(v.qty) >= 2 || Number(v.qty) > 0)
                      ? 'In stock — Default turned off because stock quantity is available'
                      : 'Turned off by default'}
                </p>
              </div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.showOnHome}
                onChange={(e) => setFormData(prev => ({ ...prev, showOnHome: e.target.checked }))}
                className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
              />
              <span className="text-sm font-['Jost'] font-medium text-[#1a1209]">Show on Homepage Collections</span>
            </label>

            {formData.giftCategories.length > 0 && (
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.showOnGiftHome}
                  onChange={(e) => setFormData(prev => ({ ...prev, showOnGiftHome: e.target.checked }))}
                  className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
                />
                <span className="text-sm font-['Jost'] font-medium text-[#1a1209]">
                  Show in &quot;Celebrate Moments with Elegance&quot; on Homepage
                </span>
              </label>
            )}

            <div className="flex items-center gap-3 pt-2">
              <input
                type="checkbox"
                checked={formData.stickerEnabled}
                onChange={(e) => setFormData(prev => ({ ...prev, stickerEnabled: e.target.checked }))}
                className="w-4 h-4 text-[#8B6914] border-[#1a1209]/20 rounded focus:ring-[#8B6914]"
              />
              <span className="text-sm font-['Jost'] font-medium text-[#1a1209]">Enable Sticker Badge</span>
            </div>

            {formData.stickerEnabled && (
              <div className="ml-7">
                <input
                  type="text"
                  value={formData.stickerText}
                  onChange={(e) => setFormData(prev => ({ ...prev, stickerText: e.target.value }))}
                  placeholder="e.g., New Arrival, Limited Edition"
                  maxLength={40}
                  className="w-full max-w-md px-3 py-2 bg-[#fbf9f4] border border-[#1a1209]/15 rounded text-sm text-[#1a1209] placeholder-[#1a1209]/50"
                />
                <p className="text-xs text-[#1a1209]/50 mt-1">Max 40 characters</p>
              </div>
            )}
          </div>
        </div>

        {/* Submit Button */}
        <div className="flex items-center justify-end gap-4">
          <button
            type="button"
            onClick={() => router.back()}
            className="px-6 py-3 border border-[#1a1209]/20 text-[#1a1209] rounded-lg hover:bg-[#1a1209]/5 transition-colors font-['Jost']"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-8 py-3 bg-[#1a1209] text-white rounded-lg hover:bg-[#8B6914] transition-colors font-['Jost'] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer shadow-lg"
          >
            {saving ? (
              <>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Processing...
              </>
            ) : (
              isAccessory ? 'Update Accessory' : 'Update Watch'
            )}
          </button>
        </div>
      </form>

      {/* Spell check modal */}
      {spellCheckResult && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[99999] p-4">
          <div className="bg-white border border-[#8B6914]/30 rounded-xl max-w-md w-full p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex items-center gap-2 text-[#8B6914] mb-3">
              <svg className="w-5 h-5 text-[#8B6914] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.286L13 21l-2.286-6.857L5 12l5.714-2.286L13 3z" />
              </svg>
              <h3 className="font-semibold text-lg">AI Spelling Suggestion</h3>
            </div>

            <p className="text-xs text-gray-500 mb-4">
              Reason: {spellCheckResult.errorDetails}
            </p>

            <div className="space-y-3 mb-6 font-['Jost']">
              <div>
                <span className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Original Text</span>
                <p className="text-sm text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-100 font-medium">
                  {spellCheckResult.originalText}
                </p>
              </div>
              <div>
                <span className="block text-[10px] font-bold text-green-600 uppercase tracking-wider mb-1">Suggested Correction</span>
                <p className="text-sm text-green-700 bg-green-50 p-2.5 rounded-lg border border-green-100 font-medium">
                  {spellCheckResult.correctedText}
                </p>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setSpellCheckResult(null)}
                className="flex-1 py-2 px-4 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 font-['Jost']"
              >
                Keep Original
              </button>
              <button
                type="button"
                onClick={() => {
                  handleApplySpelling(spellCheckResult.field, spellCheckResult.correctedText);
                  setSpellCheckResult(null);
                }}
                className="flex-1 py-2 px-4 bg-[#1a1209] hover:bg-[#8B6914] text-white font-semibold rounded-lg text-sm transition-colors font-['Jost']"
              >
                Apply Correction
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}