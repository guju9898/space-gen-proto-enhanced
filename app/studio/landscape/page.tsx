"use client"

import { useState, useEffect, useRef } from "react"
import { StudioLayout } from "@/components/Studio/StudioLayout"
import { FormPanel } from "@/components/Studio/FormPanel"
import { RequestSummary } from "@/components/Studio/RequestSummary"
import { useDesignConfig } from "@/hooks/useDesignConfig"
import { LandscapeConfig } from "@/types/studio"
import { 
  Trees, 
  Palette, 
  Sun, 
  Moon, 
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  HelpCircle
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/Studio/FormSection"
import { RealisticSlider } from "@/components/Studio/Variables/RealisticSlider"
import { StudioPreview } from "@/components/Studio/StudioPreview"
import { VariableSelect } from "@/components/ui/VariableSelect"
import { FirstPaidSessionHint } from "@/components/Studio/FirstPaidSessionHint"
import { LifecycleOffer } from "@/components/conversion/group-4/LifecycleOffer"
import { ImageOptionGrid } from "@/components/Studio/ImageOptionGrid"
import { GridPickerDialog } from "@/components/Studio/GridPickerDialog"
import { SegmentedToggle } from "@/components/Studio/SegmentedToggle"
import { buildGeminiPrompt } from "@/lib/api/buildGeminiPrompt"
import { cn } from "@/lib/utils"
import { landscapeDefaults } from "@/lib/studio/defaults"
import { GalleryPresetBanner } from "@/components/gallery/GalleryPresetBanner"
import { useGalleryPreset } from "@/components/gallery/useGalleryPreset"
import { trackPresetRenderCompleted } from "@/components/gallery/analytics"
import { isString } from "@/lib/types/typeGuards"
import { RENDER_CREDIT_COST } from "@/lib/usage/creditCost"
import { getCreditErrorMessage } from "@/lib/usage/errorMessages"
import { StudioCreditBadge } from "@/components/Studio/StudioCreditBadge"
import { useAuth } from "@/components/auth/AuthContext"
import { usePathname, useSearchParams } from "next/navigation"
import { DemoEmailGate } from "@/components/demo/DemoEmailGate"
import { DemoLimitModal } from "@/components/demo/DemoLimitModal"
import { DemoResultBar } from "@/components/demo/DemoResultBar"
import { COOKIE_NAME, DEMO_EMAIL_COOKIE } from "@/lib/demo/usage"
import { RenderActionsBar } from "@/components/Studio/RenderActionsBar"
import { SaveToProjectDialog } from "@/components/Studio/projects/SaveToProjectDialog"
import { ShareProjectDialog } from "@/components/Studio/projects/ShareProjectDialog"
import { CreateMockupDialog } from "@/components/Studio/projects/CreateMockupDialog"
import { downloadImage } from "@/lib/projects/utils"
import { enableProjectShare, disableProjectShare } from "@/app/studio/projects/actions"
import type { Project } from "@/lib/projects/types"
import { PhotoDropArea } from "@/components/Studio/PhotoDropArea"
import { useStudioV2Flag } from "@/components/Studio/StudioV2Context"
import { CameraControlsGate, PhotoStepFooter } from "@/components/Studio/StudioV2Bits"
import { DemoRendersLeft, RenderCostLine } from "@/components/Studio/OnboardingBits"
import { ResultActionsV2 } from "@/components/Studio/ResultActionsV2"
import { trackStudioEvent } from "@/components/Studio/analytics"
import { uploadJobSitePhoto } from "@/components/Studio/uploadJobSitePhoto"
import { useRenderAttempt } from "@/components/Studio/useRenderAttempt"

const gardenTypeOptions = [
  { value: "Residential", label: "Residential" },
  { value: "Commercial", label: "Commercial" },
  { value: "Public", label: "Public" }
]

const styleOptions = [
  { value: "Modern", label: "Modern" },
  { value: "Traditional", label: "Traditional" },
  { value: "Japanese", label: "Japanese" },
  { value: "Mediterranean", label: "Mediterranean" }
]

const colorPaletteOptions = [
  { value: "neutral", label: "Neutral" },
  { value: "Natural", label: "Natural" },
  { value: "Vibrant", label: "Vibrant" },
  { value: "Pastel", label: "Pastel" },
  { value: "Monochromatic", label: "Monochromatic" }
]

const lightingOptions = [
  { value: "Daylight", label: "Daylight" },
  { value: "Evening", label: "Evening" },
  { value: "Night", label: "Night" }
]

interface ImageState {
  file: File | null;
  previewUrl: string | null;
  uploadedUrl: string | null;
}

export default function LandscapeStudioPage() {
  const searchParams = useSearchParams()
  const demoMode = searchParams?.get("demo") === "true"
  const { landscape, updateConfig, setActiveStudio } = useDesignConfig()
  const { status: authStatus, openLoginModal } = useAuth()
  const pathname = usePathname()
  const [mounted, setMounted] = useState(false)
  const [currentRender, setCurrentRender] = useState<string | null>(null)
  const [latestRenders, setLatestRenders] = useState<string[]>([])
  const [isRendering, setIsRendering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Studio v2 redesign (flagged; ?studio_v2=1 turns it on in this browser).
  const studioV2 = useStudioV2Flag()
  const [noPhotoMode, setNoPhotoMode] = useState(false)
  const [realisticValue, setRealisticValue] = useState(50)
  const [imageState, setImageState] = useState<ImageState>({
    file: null,
    previewUrl: null,
    uploadedUrl: null
  })
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [photoName, setPhotoName] = useState<string | null>(null)
  const [slowRender, setSlowRender] = useState(false)
  const renderLock = useRef(false)
  const [advancedControlsOpen, setAdvancedControlsOpen] = useState(false)
  const [creditsRemaining, setCreditsRemaining] = useState<number | null>(null)
  const [demoEmail, setDemoEmail] = useState<string | null>(null)
  const [showEmailGate, setShowEmailGate] = useState(false)
  const [rendersRemaining, setRendersRemaining] = useState<number>(5)
  const [showLimitModal, setShowLimitModal] = useState(false)
  const [limitReason, setLimitReason] = useState<string | null>(null)
  const [lastSavedProject, setLastSavedProject] = useState<Project | null>(null)
  const [lastSavedRenderId, setLastSavedRenderId] = useState<string | null>(null)
  const [saveDialogOpen, setSaveDialogOpen] = useState(false)
  const [shareProject, setShareProject] = useState<Project | null>(null)
  const [mockupDialogOpen, setMockupDialogOpen] = useState(false)

  // Handle client-side initialization
  useEffect(() => {
    setMounted(true)
    setActiveStudio("landscape")
    updateConfig(landscapeDefaults)
    if (typeof document !== "undefined") {
      const match = document.cookie.match(new RegExp(`${DEMO_EMAIL_COOKIE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]+)`))
      if (match) {
        try {
          const email = decodeURIComponent(match[1].trim())
          if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) setDemoEmail(email)
        } catch (_) {}
      }
      const saved = sessionStorage.getItem("renderspace_demo_renders")
      if (saved) {
        try {
          const { current, latest } = JSON.parse(saved) as { current?: string; latest?: string[] }
          if (current) setCurrentRender(current)
          if (Array.isArray(latest) && latest.length) setLatestRenders(latest)
        } catch (_) {}
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reattachNote = useRenderAttempt("rs_attempt_landscape", (url) => setCurrentRender(url))
  const galleryPreset = useGalleryPreset("landscape")

  useEffect(() => {
    if (!isRendering) {
      setSlowRender(false)
      return
    }
    const timer = setTimeout(() => setSlowRender(true), 60_000)
    return () => clearTimeout(timer)
  }, [isRendering])

  useEffect(() => {
    if (demoMode) trackStudioEvent("demo_started", { studio: "landscape", mode: "demo" })
  }, [demoMode])

  useEffect(() => {
    if (!demoMode || typeof sessionStorage === "undefined") return
    sessionStorage.setItem(
      "renderspace_demo_renders",
      JSON.stringify({ current: currentRender, latest: latestRenders })
    )
  }, [demoMode, currentRender, latestRenders])

  // Cleanup preview URLs on unmount or when previewUrl changes
  useEffect(() => {
    return () => {
      if (imageState?.previewUrl && imageState.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imageState.previewUrl);
      }
    };
  }, [imageState?.previewUrl]);

  const setDemoCookie = () => {
    if (typeof document === "undefined") return
    const existing = document.cookie.match(new RegExp(`${COOKIE_NAME}=([^;]+)`))
    if (existing) return
    const id = crypto.randomUUID()
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(id)}; path=/; max-age=2592000`
  }

  // Early return during SSR
  if (!mounted) {
    return (
      <StudioLayout
        formContent={<FormPanel><div className="h-[800px]" /></FormPanel>}
        previewContent={<div className="h-[600px]" />}
        requestContent={<div className="h-[100px]" />}
        demoMode={demoMode}
      />
    )
  }

  const landscapeConfig = landscape

  if (!landscapeConfig) return null;

  const handleConfigChange = (key: keyof LandscapeConfig, value: string | number | File | null) => {
    updateConfig({ [key]: value })
  }

  const handleImageUpload = async (file: File, previewUrl: string) => {
    setError(null)
    setUploadError(null)
    setIsUploading(true)
    setPhotoName(file.name)
    setImageState({ file, previewUrl, uploadedUrl: null })
    try {
      const uploaded = await uploadJobSitePhoto(file)
      setNoPhotoMode(false)
      setPhotoName(uploaded.name || file.name)
      setImageState({ file, previewUrl, uploadedUrl: uploaded.url })
      handleConfigChange("image", uploaded.url)
      trackStudioEvent("photo_uploaded", { studio: "landscape", has_photo: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : "The photo didn't upload. Try again."
      setUploadError(message)
      trackStudioEvent("upload_failed", { studio: "landscape", error_class: "upload" })
    } finally {
      setIsUploading(false)
    }
  }

  const handleRender = async () => {
    if (renderLock.current || isRendering) return
    if (demoMode) {
      if (rendersRemaining <= 0) {
        setShowLimitModal(true)
        return
      }
    } else {
      if (authStatus === "initializing") return
      if (authStatus === "unauthenticated") {
        openLoginModal(pathname ?? "/studio/landscape")
        return
      }
    }

    setError(null)
    setIsRendering(true)
    renderLock.current = true
    const started = Date.now()
    try {
      const renderId = crypto.randomUUID()
      sessionStorage.setItem("rs_attempt_landscape", renderId)
      trackStudioEvent("render_started", { studio: "landscape", has_photo: Boolean(imageState.uploadedUrl), mode: demoMode ? "demo" : "account" })
      const renderConfig: Record<string, any> = {
        ...(landscapeConfig ?? {}),
        renderType: "landscape"
      }
      const finalPrompt = buildGeminiPrompt(renderConfig)
      const referenceImageUrl =
        imageState.uploadedUrl ??
        (isString(landscapeConfig?.image) && landscapeConfig.image.startsWith("http") ? landscapeConfig.image : null)

      const body: Record<string, unknown> = {
        prompt: finalPrompt,
        image: referenceImageUrl ?? null,
        renderType: "landscape",
        renderId,
      }
      if (demoMode) {
        body.demo = true
        if (demoEmail) body.demoEmail = demoEmail
      }

      const response = await fetch('/api/generate-openrouter', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        if (response.status === 429 && demoMode) {
          setShowLimitModal(true)
          setRendersRemaining(0)
          return
        }
        if (response.status === 401) {
          openLoginModal(pathname ?? '/studio/landscape')
          throw new Error('Please log in to generate images.')
        }
        const errorMessage =
          response.status === 402
            ? getCreditErrorMessage(errorData.error)
            : (errorData.error || 'Failed to generate image')
        throw new Error(errorMessage)
      }

      const data = await response.json()
      const imageUrl = data.imageUrl

      if (demoMode && data.rendersRemaining !== undefined) {
        setRendersRemaining(data.rendersRemaining)
      }
      if (!demoMode && data.usage?.creditsRemaining !== undefined) {
        setCreditsRemaining(data.usage.creditsRemaining)
      }

      if (imageUrl) {
        setCurrentRender(imageUrl)
        setLatestRenders(prev => [imageUrl, ...prev].slice(0, 4))
        trackPresetRenderCompleted()
        trackStudioEvent("render_completed", { studio: "landscape", mode: demoMode ? "demo" : "account" })
        trackStudioEvent("render_succeeded", { studio: "landscape", mode: demoMode ? "demo" : "account" })
        trackStudioEvent("render_duration", { studio: "landscape", duration_ms: Date.now() - started })
        if (!demoMode) trackStudioEvent("credit_charged", { studio: "landscape" })
      } else {
        console.error('Failed to generate image: No URL returned from API')
      }
    } catch (error) {
      console.error('Error rendering design:', error)
      setError(error instanceof Error ? error.message : "The concept didn't finish. Your photo and settings are still here. Try again.")
      trackStudioEvent("render_failed", { studio: "landscape", error_class: "generate", mode: demoMode ? "demo" : "account" })
    } finally {
      renderLock.current = false
      setIsRendering(false)
    }
  }

  const handleThumbnailClick = (renderUrl: string) => {
    setCurrentRender(renderUrl)
  }

  // Chip remove: reset to the default when there is one, otherwise clear the field.
  const handleRemoveTag = (key: string) => {
    if (key in landscapeDefaults) {
      const typedKey = key as keyof typeof landscapeDefaults
      updateConfig({
        [typedKey]: landscapeDefaults[typedKey]
      })
    } else {
      updateConfig({ [key]: "" } as never)
    }
  }
  const hasSitePhoto = Boolean(imageState?.previewUrl || imageState?.uploadedUrl)

  const photoSection = (
            <FormSection
              title="Your job-site photo"
              tips="This is the photo the concept is built from. A driveway or backyard shot in daylight works best."
            >
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground mb-2">
              JPG, PNG, or WEBP under 10MB. Large photos are compressed automatically. HEIC from an iPhone needs to be exported as a JPG first.
            </p>
            {photoName && <p className="text-xs text-foreground">{photoName}</p>}
            {uploadError && (
              <p className="text-sm text-destructive">{uploadError}</p>
            )}
            <PhotoDropArea onFile={handleImageUpload} isUploading={isUploading}>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={isUploading}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) {
                    const reader = new FileReader()
                    reader.onload = (ev) => {
                      handleImageUpload(file, ev.target?.result as string)
                    }
                    reader.readAsDataURL(file)
                  }
                  e.target.value = ""
                }}
                className="hidden"
                id="image-upload"
              />
              <label
                htmlFor="image-upload"
                className={isUploading ? "cursor-wait flex flex-col items-center space-y-2" : "cursor-pointer flex flex-col items-center space-y-2"}
              >
                <div className="p-3 rounded-full bg-muted">
                  <ImageIcon className="w-6 h-6 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm font-medium">{isUploading ? "Uploading..." : "Click to upload"}</p>
                  <p className="text-xs text-muted-foreground">or drag and drop</p>
                </div>
                {imageState.previewUrl && (
                  <div className="mt-4">
                    <img
                      src={imageState.previewUrl}
                      alt="Preview of the uploaded yard photo before rendering"
                      className="max-h-48 rounded-lg object-cover"
                    />
                  </div>
                )}
              </label>
            </PhotoDropArea>
            <div className="text-xs text-muted-foreground space-y-1">
              <p>Supported formats: JPG, PNG, WEBP</p>
              <p>Max size: 10MB</p>
              <p>Higher resolution images produce better results.</p>
              <p>Avoid blurry, dark, or heavily compressed images.</p>
            </div>
          </div>
                        <PhotoStepFooter photoUrl={imageState?.previewUrl ?? imageState?.uploadedUrl ?? null} hasPhoto={hasSitePhoto} noPhotoMode={noPhotoMode} onNoPhotoModeChange={setNoPhotoMode} />
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="landscape-notes">Anything specific?</label>
              <textarea
                id="landscape-notes"
                value={landscapeConfig?.notes ?? ""}
                placeholder="e.g. linear pool, keep the oak tree"
                maxLength={500}
                onChange={(event) => handleConfigChange("notes", event.target.value)}
                className="w-full min-h-20 rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            {!hasSitePhoto && (
              <p className="text-xs text-muted-foreground">No photo attached. The concept will not be based on this property.</p>
            )}
            </FormSection>
  )


      const formContent = (
        <FormPanel>
          <div className="space-y-10">
            <GalleryPresetBanner
              category="landscape"
              state={galleryPreset}
              hasPhoto={Boolean(imageState.previewUrl || imageState.uploadedUrl)}
              brief={landscape.presetBrief ?? ""}
            />
        {photoSection}
            {/* Essential Controls - Always Visible */}
            <FormSection
              title="Project Basics"
              tips="Core landscape definition—garden type and theme. These choices set the overall use case and style."
            >
              <div className="space-y-6">
                <div>
                  <GridPickerDialog
                    label="Garden Type"
                    value={landscapeConfig?.gardenType ?? landscapeDefaults.gardenType}
                    options={gardenTypeOptions.map(opt => ({
                      value: opt.value,
                      label: opt.label,
                      icon: Trees
                    }))}
                    placeholder="Select garden type"
                    onChange={(value) => handleConfigChange("gardenType", value)}
                  />
                </div>
                <div>
                  <VariableSelect
                    label="Theme Style"
                    value={landscapeConfig?.themeStyle ?? landscapeDefaults.style}
                    options={["modern", "zen", "tropical", "mediterranean", "cottage", "formal"]}
                    placeholder="Select or type theme style"
                    onChange={(value) => handleConfigChange("themeStyle", value)}
                  />
                </div>
                <div>
                  <VariableSelect
                    label="Color palette"
                    value={landscapeConfig?.colorPalette ?? landscapeDefaults.colorPalette}
                    options={colorPaletteOptions.map((option) => option.value)}
                    placeholder="Select a color palette"
                    onChange={(value) => handleConfigChange("colorPalette", value)}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection
              title="Lighting"
              tips="Time of day and light quality in the scene. Use this to control mood and visibility of planting and hardscape."
            >
              <div className="space-y-6">
                <div>
                  <VariableSelect
                    label="Lighting"
                    value={landscapeConfig?.lighting ?? landscapeDefaults.lighting}
                    options={lightingOptions.map(opt => opt.value)}
                    placeholder="Select or type lighting"
                    onChange={(value) => handleConfigChange("lighting", value)}
                  />
                </div>
                <div>
                  <VariableSelect
                    label="Time of Day"
                    value={landscapeConfig?.timeOfDay ?? "morning"}
                    options={["morning", "afternoon", "evening", "night"]}
                    placeholder="Select time of day"
                    onChange={(value) => handleConfigChange("timeOfDay", value)}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection
              title="Hardscape & Water"
              tips="Paths, paving, decks, and water features. These elements structure circulation and focal moments."
            >
              <div className="space-y-6">
                <div>
                  <VariableSelect
                    label="Hardscaping"
                    value={landscapeConfig?.hardscaping ?? "pavers"}
                    options={["gravel", "pavers", "concrete", "stone", "wood deck"]}
                    placeholder="Select or type hardscaping"
                    onChange={(value) => handleConfigChange("hardscaping", value)}
                  />
                </div>
                <div>
                  <VariableSelect
                    label="Water Feature"
                    value={landscapeConfig?.waterFeature ?? "none"}
                    options={["fountain", "pond", "stream", "waterfall", "pool", "none"]}
                    placeholder="Select or type water feature"
                    onChange={(value) => handleConfigChange("waterFeature", value)}
                  />
                </div>
              </div>
            </FormSection>

            {/* Advanced (Optional) - Collapsed by Default */}
            <div className="border-t border-border pt-6">
              <button
                onClick={() => {
                  if (!advancedControlsOpen) trackStudioEvent("more_options_opened", { studio_version: studioV2 ? "v2" : "v1" })
                  setAdvancedControlsOpen(!advancedControlsOpen)
                }}
                className="w-full flex items-center justify-between text-left mb-2"
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium text-muted-foreground">{studioV2 ? "More options" : "Advanced (Optional)"}</h3>
                </div>
                {advancedControlsOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground transition-transform duration-150" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-150" />
                )}
              </button>
              <p className="text-xs text-muted-foreground/70 mb-4">Subtle refinements — defaults work well for most projects</p>
              
              {advancedControlsOpen && (
                <div className="space-y-10 mt-4 opacity-90 animate-in fade-in-0 duration-150">
                  <FormSection
                    title="Planting"
                    tips="Types of plants and how dense they should feel. Great for dialing in lush vs minimal gardens."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Plant Types"
                          value={landscapeConfig?.plantTypes ?? ""}
                          options={["succulents", "trees", "shrubs", "flowers", "grasses", "vines"]}
                          placeholder="Select or type plant types"
                          onChange={(value) => handleConfigChange("plantTypes", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Planting Density"
                          value={landscapeConfig?.plantingDensity?.toString() ?? ""}
                          options={["0", "25", "50", "75", "100"]}
                          placeholder="Select planting density"
                          onChange={(value) => handleConfigChange("plantingDensity", value ? parseInt(value, 10) : null)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Topography"
                    tips="Overall shape of the land—flat, sloped, or terraced. Helps the AI understand grading and level changes."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Topography"
                          value={landscapeConfig?.topography ?? ""}
                          options={["flat", "sloped", "terraced", "hilly"]}
                          placeholder="Select or type topography"
                          onChange={(value) => handleConfigChange("topography", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Furniture & Structures"
                    tips="Built elements like pergolas and seating that make the space usable for people."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Outdoor Furniture"
                          value={landscapeConfig?.outdoorFurniture ?? ""}
                          options={["bench", "outdoor sofa", "dining set", "hammock", "none"]}
                          placeholder="Select or type outdoor furniture"
                          onChange={(value) => handleConfigChange("outdoorFurniture", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Seating Feature"
                          value={landscapeConfig?.seatingFeature ?? ""}
                          options={["bench", "outdoor-sofa", "dining-set", "hammock", "swing", "none"]}
                          placeholder="Select or type seating feature"
                          onChange={(value) => handleConfigChange("seatingFeature", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Structures"
                          value={landscapeConfig?.structures ?? ""}
                          options={["pergola", "gazebo", "arbor", "trellis", "none"]}
                          placeholder="Select or type structures"
                          onChange={(value) => handleConfigChange("structures", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Lighting Details"
                    tips="How intense the landscape lighting should feel, independent of time of day."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Lighting Intensity"
                          value={landscapeConfig?.lightingIntensity?.toString() ?? ""}
                          options={["0", "25", "50", "75", "100"]}
                          placeholder="Select lighting intensity"
                          onChange={(value) => handleConfigChange("lightingIntensity", value ? parseInt(value, 10) : null)}
                        />
                      </div>
                    </div>
                  </FormSection>


                  <FormSection
                    title="Activity & Interaction"
                    tips="Play, movement, and interactive elements that define how people use the landscape."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Play Activity Area"
                          value={landscapeConfig?.playActivityArea ?? ""}
                          options={["playground", "sports court", "none"]}
                          placeholder="Select or type play activity area"
                          onChange={(value) => handleConfigChange("playActivityArea", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Interactive Elements"
                          value={landscapeConfig?.interactiveElements ?? ""}
                          options={["stepping stones", "pathway", "bridge", "none"]}
                          placeholder="Select or type interactive elements"
                          onChange={(value) => handleConfigChange("interactiveElements", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Materials"
                    tips="Walls and vertical materials that frame the garden and define boundaries."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Wall Materials"
                          value={landscapeConfig?.wallMaterials ?? ""}
                          options={["stone", "brick", "wood", "concrete", "none"]}
                          placeholder="Select or type wall materials"
                          onChange={(value) => handleConfigChange("wallMaterials", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Environment / Climate"
                    tips="Climate and weather conditions so the planting and light feel believable for the region."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Climate Zone"
                          value={landscapeConfig?.climateZone ?? ""}
                          options={["temperate", "tropical", "arid", "continental"]}
                          placeholder="Select or type climate zone"
                          onChange={(value) => handleConfigChange("climateZone", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Weather"
                          value={landscapeConfig?.weather ?? ""}
                          options={["sunny", "cloudy", "rainy", "foggy"]}
                          placeholder="Select or type weather"
                          onChange={(value) => handleConfigChange("weather", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Visual Framing"
                    tips="Overall shape of the space and camera angle. Use this to control how the garden is framed in the shot."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Scale"
                          value={landscapeConfig?.scale ?? ""}
                          options={["human", "grand", "intimate"]}
                          placeholder="Select or type scale"
                          onChange={(value) => handleConfigChange("scale", value)}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Geometry"
                          value={landscapeConfig?.geometry ?? landscapeConfig?.gardenGeometry ?? ""}
                          options={["rectangular", "square", "circular", "l-shaped", "u-shaped"]}
                          placeholder="Select geometry"
                          onChange={(value) => updateConfig({ geometry: value, gardenGeometry: value })}
                        />
                      </div>
                      <div>
                        <VariableSelect
                          label="Camera Angle"
                          value={landscapeConfig?.cameraAngle ?? ""}
                          options={["eye level", "high angle", "low angle", "bird's eye", "worm's eye", "overhead"]}
                          placeholder="Select or type camera angle"
                          onChange={(value) => handleConfigChange("cameraAngle", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Nature"
                    tips="Optional wildlife details like birds or butterflies to add life without cluttering the design."
                  >
                    <div className="space-y-6">
                      <div>
                        <VariableSelect
                          label="Wildlife Elements"
                          value={landscapeConfig?.wildlifeElements ?? ""}
                          options={["birds", "butterflies", "none"]}
                          placeholder="Select or type wildlife elements"
                          onChange={(value) => handleConfigChange("wildlifeElements", value)}
                        />
                      </div>
                    </div>
                  </FormSection>

                  {/* Advanced Controls - Architect, Lens, etc. */}
                  <CameraControlsGate>
<div className="border-t border-border pt-6">
                    <div className="space-y-4 opacity-90">
                      {/* Architect Influence */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <label className="text-sm font-medium text-muted-foreground">
                            Architect Influence
                          </label>
                          <div className="group relative">
                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                            <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-64 p-2 bg-popover border border-border rounded-md text-xs text-muted-foreground z-10">
                              A subtle architectural influence used to refine proportions and detailing. This does not change the selected style.
                            </div>
                          </div>
                        </div>
                        <VariableSelect
                          value={landscapeConfig?.advanced?.architectInfluence ?? "none"}
                          options={["none", "foster", "gehry", "calatrava", "hadid", "koolhaas"]}
                          placeholder="Select or type architect influence"
                          onChange={(value) => updateConfig({ 
                            advanced: { 
                              ...(landscapeConfig?.advanced || {}), 
                              architectInfluence: value 
                            } 
                          })}
                        />
                      </div>

                      {/* Lens */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <label className="text-sm font-medium text-muted-foreground">
                            Lens
                          </label>
                          <div className="group relative">
                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                            <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-64 p-2 bg-popover border border-border rounded-md text-xs text-muted-foreground z-10">
                              Simulates real-world camera lenses to affect depth and perspective. Moderate lenses produce the most natural results.
                            </div>
                          </div>
                        </div>
                        <VariableSelect
                          value={landscapeConfig?.advanced?.lens ?? "standard"}
                          options={["standard", "wide", "telephoto", "fisheye", "ultra-wide"]}
                          placeholder="Select lens"
                          onChange={(value) => updateConfig({ 
                            advanced: { 
                              ...(landscapeConfig?.advanced || {}), 
                              lens: value 
                            } 
                          })}
                        />
                        {(landscapeConfig?.advanced?.lens === "fisheye" || landscapeConfig?.advanced?.lens === "ultra-wide") && (
                          <p className="mt-1 text-xs text-muted-foreground/70">Extreme lenses may exaggerate space.</p>
                        )}
                      </div>

                      {/* Geometry */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <label className="text-sm font-medium text-muted-foreground">
                            Geometry
                          </label>
                          <div className="group relative">
                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                            <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-64 p-2 bg-popover border border-border rounded-md text-xs text-muted-foreground z-10">
                              Guides the overall form language of the design. Geometry refines form, not layout.
                            </div>
                          </div>
                        </div>
                        <VariableSelect
                          value={landscapeConfig?.advanced?.geometry ?? "balanced"}
                          options={["balanced", "rectangular", "curved", "angular", "organic"]}
                          placeholder="Select or type geometry"
                          onChange={(value) => updateConfig({ 
                            advanced: { 
                              ...(landscapeConfig?.advanced || {}), 
                              geometry: value 
                            } 
                          })}
                        />
                      </div>

                      {/* Symmetry */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <label className="text-sm font-medium text-muted-foreground">
                            Symmetry
                          </label>
                          <div className="group relative">
                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                            <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-64 p-2 bg-popover border border-border rounded-md text-xs text-muted-foreground z-10">
                              Adjusts how balanced or asymmetrical the composition feels. Subtle symmetry often produces the most natural results.
                            </div>
                          </div>
                        </div>
                        <VariableSelect
                          value={landscapeConfig?.advanced?.symmetry ?? "subtle"}
                          options={["subtle", "balanced", "asymmetrical", "symmetrical"]}
                          placeholder="Select or type symmetry"
                          onChange={(value) => updateConfig({ 
                            advanced: { 
                              ...(landscapeConfig?.advanced || {}), 
                              symmetry: value 
                            } 
                          })}
                        />
                      </div>

                      {/* Mood & Atmosphere */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <label className="text-sm font-medium text-muted-foreground">
                            Mood & Atmosphere
                          </label>
                          <div className="group relative">
                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                            <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-64 p-2 bg-popover border border-border rounded-md text-xs text-muted-foreground z-10">
                              Sets the emotional tone using light, contrast, and environment. Mood enhances the design without overpowering it.
                            </div>
                          </div>
                        </div>
                        <VariableSelect
                          value={landscapeConfig?.advanced?.mood ?? "neutral"}
                          options={["neutral", "calm", "dramatic", "serene", "energetic"]}
                          placeholder="Select or type mood"
                          onChange={(value) => updateConfig({ 
                            advanced: { 
                              ...(landscapeConfig?.advanced || {}), 
                              mood: value 
                            } 
                          })}
                        />
                        {landscapeConfig?.advanced?.mood === "dramatic" && (
                          <p className="mt-1 text-xs text-muted-foreground/70">Intense moods work best with simple materials.</p>
                        )}
                      </div>
                    </div>
                  </div>
</CameraControlsGate>
                </div>
              )}
            </div>

            <div className="space-y-6">
          <div>
            <label className="text-sm text-muted-foreground mb-1 block">
              Rendering Style
            </label>
            <RealisticSlider
              value={landscapeConfig?.realism ?? landscapeDefaults.realism}
              onChange={(value) => handleConfigChange("realism", value)}
            />
          </div>
          
          {(error || reattachNote) && (
            <div className="bg-destructive/10 text-destructive px-4 py-2 rounded-md text-sm">
              <p>{error || reattachNote}</p>
              {error && (error.includes("credit") || error.includes("plan") || error.includes("Intro Plan")) && (
                <a href="/pricing" className="mt-1 inline-block font-medium underline">Upgrade your plan</a>
              )}
            </div>
          )}
          {slowRender && isRendering && (
            <p className="text-xs text-muted-foreground">Taking longer than usual. Stay on this page — this attempt is still running.</p>
          )}
          
          {demoMode ? (
            <DemoRendersLeft remaining={rendersRemaining} />
          ) : (
            <div className="pt-4 space-y-2">
              <StudioCreditBadge remainingOverride={creditsRemaining} />
              {!studioV2 && (<><div className="text-xs text-muted-foreground">
                This render uses {RENDER_CREDIT_COST} credit
              </div>
              <div className="text-xs text-muted-foreground italic">
                Credits are only deducted after a successful render appears.
              </div></>)}
            </div>
          )}

          {!demoMode && <FirstPaidSessionHint className="mt-4" />}
          <LifecycleOffer busy={isRendering || isUploading} completedRenders={latestRenders.length} />
          <div
            className={cn(
              "pt-4 border-t border-border",
              studioV2 && "sticky bottom-0 z-10 -mx-6 px-6 pb-4 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85"
            )}
          >
            <Button 
              className={cn(
                "w-full bg-primary text-primary-foreground px-4 py-2 rounded-md font-medium",
                "transition-all duration-150 ease-out",
                "hover:bg-primary/90 hover:shadow-md hover:shadow-primary/20",
                "active:scale-[0.98]",
                "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-none",
                isRendering && "cursor-wait"
              )}
              onClick={() => handleRender()}
              disabled={(studioV2 && !hasSitePhoto && !noPhotoMode) || ((demoMode ? rendersRemaining <= 0 : authStatus === "initializing") || isRendering)}
            >
              {studioV2 && !hasSitePhoto && !noPhotoMode && !isRendering
                ? "Add a photo to start"
                : authStatus === "initializing" && !demoMode
                ? "Checking..."
                : isRendering
                  ? "Rendering..."
                  : demoMode && rendersRemaining <= 0
                    ? "Demo limit reached"
                    : "Render Design"}
            </Button>
            <RenderCostLine demoMode={demoMode} demoRemaining={rendersRemaining} credits={creditsRemaining} cost={RENDER_CREDIT_COST} />
          </div>
        </div>
      </div>
    </FormPanel>
  )

  const previewContent = (
    <div className="bg-card rounded-lg border border-border p-6 space-y-4">
      <StudioPreview
        currentRender={currentRender}
        latestRenders={latestRenders}
        isRendering={isRendering}
        onThumbnailClick={handleThumbnailClick}
        demoMode={demoMode}
      />
      {demoMode && currentRender && (
        <DemoResultBar
          rendersRemaining={rendersRemaining}
          hasPhoto={hasSitePhoto}
          sourceImageUrl={imageState?.uploadedUrl ?? imageState?.previewUrl ?? null}
          resultImageUrl={currentRender}
          onUpgrade={(reason) => {
            setLimitReason(reason ?? null)
            setShowLimitModal(true)
          }}
        />
      )}
      {!demoMode && studioV2 && (
        <ResultActionsV2
          studio="landscape"
          currentRender={currentRender}
          isRendering={isRendering}
          sourceImageUrl={imageState?.uploadedUrl ?? null}
        />
      )}
      {!demoMode && !studioV2 && (
        <RenderActionsBar
          currentRenderUrl={currentRender}
          projectType="landscape"
          hasSavedProject={!!lastSavedProject}
          onDownload={() => {
            if (currentRender) downloadImage(currentRender, "landscape-render.png")
          }}
          onSaveToProject={() => setSaveDialogOpen(true)}
          onShareProject={() => lastSavedProject && setShareProject(lastSavedProject)}
          onCreateMockup={() => setMockupDialogOpen(true)}
        />
      )}
    </div>
  )

  const requestContent = (
    <RequestSummary
      config={landscapeConfig ?? undefined}
      onRemove={handleRemoveTag}
      onClearAll={() => {
        updateConfig({ ...landscapeDefaults, presetBrief: "" })
        galleryPreset.clear()
        setCurrentRender(null)
        setLatestRenders([])
      }}
    />
  )
  return (
    <>
      <StudioLayout
        formContent={formContent}
        studioV2={studioV2}
        hasPhoto={hasSitePhoto}
        noPhotoMode={noPhotoMode}
        previewContent={previewContent}
        requestContent={requestContent}
        demoMode={demoMode}
      />
      {!demoMode && (
        <>
          <SaveToProjectDialog
            open={saveDialogOpen}
            onOpenChange={setSaveDialogOpen}
            projectType="landscape"
            imageUrl={currentRender ?? ""}
            sourceImageUrl={imageState.uploadedUrl ?? (landscapeConfig && isString(landscapeConfig.image) && landscapeConfig.image ? String(landscapeConfig.image) : null)}
            onSuccess={(projectId, renderId, projectName) => {
              const now = new Date().toISOString()
              setLastSavedProject({
                id: projectId,
                userId: "",
                name: projectName,
                projectType: "landscape",
                coverImageUrl: currentRender,
                renderCount: 1,
                updatedAt: now,
                createdAt: now,
                shareSlug: null,
                isShared: false,
              })
              setLastSavedRenderId(renderId)
            }}
          />
          <ShareProjectDialog
            project={shareProject}
            open={!!shareProject}
            onOpenChange={(open) => !open && setShareProject(null)}
            onEnableShare={async (projectId) => {
              const result = await enableProjectShare(projectId)
              if ("error" in result) return result
              if (lastSavedProject && lastSavedProject.id === projectId) {
                setLastSavedProject((p) => (p ? { ...p, shareSlug: result.slug, isShared: true } : p))
              }
              setShareProject((p) => (p && p.id === projectId ? { ...p, shareSlug: result.slug, isShared: true } : p))
              return { slug: result.slug }
            }}
            onDisableShare={async (projectId) => {
              const result = await disableProjectShare(projectId)
              if ("error" in result) return result
              if (lastSavedProject && lastSavedProject.id === projectId) {
                setLastSavedProject((p) => (p ? { ...p, isShared: false } : p))
              }
              setShareProject((p) => (p && p.id === projectId ? { ...p, isShared: false } : p))
              return {}
            }}
          />
          <CreateMockupDialog
            open={mockupDialogOpen}
            onOpenChange={setMockupDialogOpen}
            renderId={lastSavedRenderId}
          />
        </>
      )}
      {demoMode && (
        <>
          <DemoEmailGate
            open={showEmailGate}
            onDismiss={() => setShowEmailGate(false)}
            onContinue={(email) => {
              setDemoEmail(email)
              setShowEmailGate(false)
              setDemoCookie()
              fetch(`/api/demo-render?email=${encodeURIComponent(email)}`, { credentials: "include" })
                .then((r) => r.json())
                .then((d) => {
                  if (typeof d.rendersRemaining === "number") setRendersRemaining(d.rendersRemaining)
                })
                .catch(() => {})
            }}
          />
          <DemoLimitModal
            open={showLimitModal}
            onClose={() => {
              setShowLimitModal(false)
              setLimitReason(null)
            }}
            reason={limitReason}
            renders={[currentRender, ...latestRenders].filter((r): r is string => Boolean(r))}
          />
        </>
      )}
    </>
  )
} 
