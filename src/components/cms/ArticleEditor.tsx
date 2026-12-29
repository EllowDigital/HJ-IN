import {storySlug} from "@/lib/cms/slug";
import {articleStatusLabels} from "@/lib/cms/listing";
import {formatDate} from "@/data/news";
import {ArticleBody} from "@/components/news/ArticleBody";
import {ShareButton} from "@/components/news/ShareButton";
import {articleSharePath} from "@/lib/share";
import {Dialog, DialogContent, DialogTitle} from "@/components/ui/dialog";
import {toast} from "sonner";
import { useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker } from "@tanstack/react-router";
import {
  articleOptions,
  saveArticle,
  getEditorialArticle,
  articleHistory,
  editorialMedia,
} from "@/lib/cms/articles.functions";
import { MediaPicker } from "./MediaPicker";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { RichEditor } from "./RichEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSkeleton } from "@/components/loading/Loaders";

import { suggestSeo } from "@/lib/cms/seo-ai.functions";
import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ArticleClassification } from "./ArticleClassification";
import {
  normalizeLocations,
  emptyLocation,
  type CoverageLevel,
  type CoverageLocation,
} from "@/lib/cms/classification";

import {
  articleInputSchema,
  articleValidationMessage,
  scheduledPublicationTime,
} from "@/lib/cms/article-input";

type Status = "draft" | "in_review" | "scheduled" | "published" | "archived";
export function ArticleEditor({ articleId }: { articleId?: string }) {

  const client = useQueryClient();
  const generateSeo = useServerFn(suggestSeo);
  const [seoPending, setSeoPending] = useState(false),
    [seoError, setSeoError] = useState(""),
    [suggestions, setSuggestions] = useState<Awaited<ReturnType<typeof suggestSeo>> | null>(null);
  const mediaFn = useServerFn(editorialMedia);
  const optionsFn = useServerFn(articleOptions),
    saveFn = useServerFn(saveArticle),
    getFn = useServerFn(getEditorialArticle),
    accessFn = useServerFn(getStaffAccess);
  const options = useQuery({
    queryKey: ["article-options"],
    queryFn: () => optionsFn(),
    retry: false,
  });
  const access = useQuery({ queryKey: ["staff-access"], queryFn: () => accessFn(), retry: false });
  const loaded = useQuery({
    queryKey: ["editorial-article", articleId],
    queryFn: () => getFn({ data: { id: articleId ?? "" } }),
    enabled: Boolean(articleId),
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: false,
  });
  const [title, setTitle] = useState(""),
    [subtitle, setSubtitle] = useState(""),
    [slug, setSlug] = useState(""),
    [excerpt, setExcerpt] = useState(""),
    [category, setCategory] = useState(""),
    [secondary, setSecondary] = useState<string[]>([]),
    [coverage, setCoverage] = useState<CoverageLevel>("none"),
    [locations, setLocations] = useState<CoverageLocation[]>([]),
    [author, setAuthor] = useState(""),
    [seoTitle, setSeoTitle] = useState(""),
    [seoDescription, setSeoDescription] = useState(""),
    [schedule, setSchedule] = useState(""),
    [featured, setFeatured] = useState(false),
    [breaking, setBreaking] = useState(false),
    [tags, setTags] = useState<string[]>([]),
    [content, setContent] = useState<JSONContent>({
      type: "doc",
      content: [{ type: "paragraph" }],
    }),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState(false),
    [id, setId] = useState<string | null>(articleId ?? null),
    [version, setVersion] = useState<string | null>(null),
    [number,setNumber]=useState<number>(),[video,setVideo]=useState<string|null>(null),[videoUrl,setVideoUrl]=useState(""),[manual,setManual]=useState(false),[preview,setPreview]=useState(false),
    [publishedAt, setPublishedAt] = useState<string | null>(null),
    [status, setStatus] = useState<Status>("draft");
  const [featuredMedia, setFeaturedMedia] = useState<string | null>(null),
    [socialMedia, setSocialMedia] = useState<string | null>(null),
    [featuredUrl, setFeaturedUrl] = useState(""),
    [dirty, setDirty] = useState(false);
  const initialized=useRef(false),editCount=useRef(0);
  const [change,setChange]=useState(0);
  function changed(){editCount.current++;setChange(editCount.current);setDirty(true);setMessage("")}
  useBlocker({
    shouldBlockFn: () =>
      dirty && !window.confirm("बिना सहेजे बदलाव छोड़ें?"),
    enableBeforeUnload: dirty,
  });
  useEffect(() => {
    if (!loaded.data || initialized.current) return; initialized.current=true;
    const a = loaded.data.article;
    setId(a.id);
    setVersion(a.updated_at);
    setNumber(a.article_number); setVideo(loaded.data.videoId??null); setManual(true);
    setTitle(a.title);
    setSubtitle(a.subtitle ?? "");
    setSlug(a.slug);
    setExcerpt(a.excerpt ?? "");
    setCategory(a.category_id);
    setSecondary(loaded.data.secondaryCategories ?? []);
    setCoverage(
      (a.coverage_level !== "none"
        ? a.coverage_level
        : a.location_scope === "city"
          ? "local"
          : a.location_scope === "state"
            ? "state"
            : "none") as CoverageLevel,
    );
    setLocations(
      loaded.data.locations ??
        (a.location_state
          ? [{ ...emptyLocation(), state: a.location_state, city: a.location_city ?? "" }]
          : []),
    );
    setAuthor(a.author_id ?? "");
    setSeoTitle(a.seo_title ?? "");
    setSeoDescription(a.seo_description ?? "");
    setFeatured(a.is_featured);
    setBreaking(a.is_breaking);
    setPublishedAt(a.published_at);
    setStatus(a.status);
    setFeaturedMedia(a.featured_media_id);
    setSocialMedia(a.social_media_id);
    setDirty(false);
    setSchedule("");
    setFeaturedUrl("");
    setTags(loaded.data.tags);
    const body = a.content as { blocks?: JSONContent[] };
    setContent({ type: "doc", content: body.blocks ?? [] });
    if (a.scheduled_at) {
      const date = new Date(a.scheduled_at);
      date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      setSchedule(date.toISOString().slice(0, 16));
    }
    const mediaIds = validateImageIds(body.blocks ?? []);
    if (a.featured_media_id) mediaIds.push(a.featured_media_id);
    const movie=loaded.data.videoId; if(movie)mediaIds.push(movie);
    if (mediaIds.length)
      void mediaFn({ data: { ids: [...new Set(mediaIds)] } })
        .then((assets) => {
          if(editCount.current)return;
setVideoUrl(assets.find(x=>x.id===movie)?.url??"");
          setFeaturedUrl(assets.find((x) => x.id === a.featured_media_id)?.url ?? "");
          const replace = (node: JSONContent): JSONContent => ({
            ...node,
            ...(node.type === "image"
              ? {
                  attrs: {
                    ...node.attrs,
                    src:
                      assets.find((x) => x.id === node.attrs?.["mediaId"])?.url ??
                      node.attrs?.["src"],
                  },
                }
              : {}),
            ...(node.content ? { content: node.content.map(replace) } : {}),
          });
          setContent({ type: "doc", content: (body.blocks ?? []).map(replace) });
        })
        .catch(() => setMessage("कुछ तस्वीरें उपलब्ध नहीं हैं।"));
  }, [loaded.data, mediaFn]);

  const saving = useRef(false);
  async function save(next: Status,automatic=false) {
    if (saving.current) return;
    const at=editCount.current;
    if (
      (next === "published" || next === "archived") &&
      !window.confirm(
        next === "published" ? "ख़बर अभी प्रकाशित करें?" : "ख़बर संग्रह में भेजें?",
      )
    )
      return;
    saving.current = true;
    setPending(true);
    setMessage("");
    try {
      const normalizedLocations = normalizeLocations(coverage, locations);
      const firstLocation = normalizedLocations[0];
      const parsed = articleInputSchema.safeParse({
        id,
        expected_updated_at: version,
        video_id:video,
        title,
        subtitle,
        slug,
        excerpt,
        content: { version: 1, blocks: (content.content ?? []) as Record<string, unknown>[] },
        category_id: category,
        secondary_categories: secondary,
        coverage_level: coverage,
        locations: normalizedLocations,
        location_scope:
          coverage === "local"
            ? "city"
            : ["state", "district"].includes(coverage)
              ? "state"
              : "none",
        location_state: firstLocation?.state || null,
        location_city: coverage === "local" ? firstLocation?.city || null : null,
        author_id: author || null,
        featured_media_id: featuredMedia,
        social_media_id: socialMedia,
        status: next,
        is_featured: featured,
        is_breaking: breaking,
        seo_title: seoTitle || title.slice(0,70),
        seo_description: seoDescription || excerpt.slice(0,170),
        scheduled_at: next === "scheduled" ? scheduledPublicationTime(schedule) : null,
        published_at: next === "published" ? (publishedAt ?? new Date().toISOString()) : publishedAt,
        tags,
        media: [],
      });
      if (!parsed.success) {
        setMessage(articleValidationMessage(parsed.error));
        return;
      }
      const result = await saveFn({ data: parsed.data });

      setId(result.id);
      setNumber(result.article_number);
      setVersion(result.updated_at);
      setPublishedAt(result.published_at);
      setStatus(next);
      if(at===editCount.current){
        setDirty(false);
        setMessage(automatic?"मसौदा अपने आप सहेजा गया।":"ख़बर सहेजी गई।");
      }
      client.removeQueries({queryKey:["editorial-article",result.id],type:"inactive"});
      void Promise.all(["cms-records","cms-dashboard","cms-analytics","published-news","cms-media","article-history","search-suggestions","editorial-article"].map(key=>client.invalidateQueries({queryKey:[key]})));
    }catch(e){setMessage(e instanceof Error && /[ऀ-ॿ]/.test(e.message)?e.message:"ख़बर नहीं सहेजी गई। कनेक्शन और अनुमति जाँचें।");}
    finally{saving.current=false;setPending(false)}
  }
  const saveCurrent=useRef(save);
  useEffect(()=>{saveCurrent.current=save});
  useEffect(()=>{
    if(!dirty||status!=="draft"||pending||message||!category||!title||!slug)return;
    const timer=setTimeout(()=>void saveCurrent.current("draft",true),2500);
    return ()=>clearTimeout(timer);
  },[change,dirty,status,pending,message,category,title,slug]);
  const mayPublish=access.data && access.data.role!=="journalist";
  if(options.isPending||access.isPending||(articleId&&loaded.isPending))return <FormSkeleton fields={7}/>;
  if(options.error||access.error||loaded.error||!options.data)return <p role="alert">ख़बर या उससे जुड़ी जानकारी नहीं मिली। अपनी अनुमति जाँचें।</p>;
  const data=options.data;
  const context={title,number};
  const plain=bodyText(content.content??[]);
  const box="grid min-w-0 gap-4 border border-border p-4 sm:p-5";
  const suggestedTitle=title.slice(0,60);
  const suggestedDescription=(excerpt||plain).trim().slice(0,155);
  function field(label:string,value:string,set:(v:string)=>void,max:number,long=false,required=false){
   const props={value,maxLength:max,"aria-label":label,required,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{set(e.target.value);changed()}};
   return <label className="grid min-w-0 gap-2 text-sm font-medium"><span>{label}{required?" *":" · वैकल्पिक"} <small className="float-right tabular-nums">{value.length}/{max}</small></span>{long?<Textarea {...props}/>:<Input {...props}/>}</label>
  }
  return <div className="mx-auto max-w-5xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <div><Link to="/admin/articles" className="text-sm text-primary">← सभी ख़बरें</Link>
     <h1 className="mt-2 text-3xl">{id?"ख़बर संपादित करें":"नई ख़बर"}</h1></div>
     <Badge>{articleStatusLabels[status]}</Badge>
     {number&&<Button variant="outline" onClick={()=>navigator.clipboard.writeText(String(number)).then(()=>toast.success("क्रमांक कॉपी हुआ।")).catch(()=>toast.error("क्रमांक कॉपी नहीं हुआ।"))}>#{number} · कॉपी करें</Button>}
     {status==="published"&&number&&<ShareButton title={title} path={articleSharePath(number)}/>}
    </div>
    <p className="text-sm text-muted-foreground">* ज़रूरी जानकारी। शीर्षक और मुख्य श्रेणी देने पर मसौदा अपने आप सहेजा जाता है।</p>
    <section className={box}>
      <h2 className="text-xl">१. समाचार शीर्षक और मूल जानकारी</h2>
      {field("शीर्षक",title,v=>{setTitle(v);if(!manual)setSlug(storySlug(v))},500,false,true)}
      {field("उपशीर्षक",subtitle,setSubtitle,500)}
      <Label className="grid gap-2">लेखक · वैकल्पिक<select className="min-h-11 w-full border bg-background p-2" value={author} onChange={e=>{setAuthor(e.target.value);changed()}}><option value="">लेखक चुनें</option>{data.authors.map(a=><option key={a.id} value={a.id}>{a.name_hi}</option>)}</select></Label>
      <details><summary>लिंक का नाम बदलें</summary>{field("लिंक का नाम",slug,v=>{setManual(true);setSlug(v)},300,false,true)}
      <Button variant="outline" onClick={()=>{setSlug(storySlug(title));setManual(false);changed()}}>शीर्षक से बनाएं</Button></details>
      <small className="break-all text-muted-foreground" dir="ltr">/news/{slug||"…"}-{number??"…"}</small>
    </section>
    <section className={box}>
     <h2 className="text-xl">२. समाचार सामग्री और विवरण</h2>
     {field("सारांश",excerpt,setExcerpt,3000,true)}
     <RichEditor uploadContext={{...context,kind:"body"}} value={content} onChange={value=>{setContent(value);changed()}}/>
     <small>{plain.length} अक्षर · {plain.split(/\s+/).filter(Boolean).length} शब्द</small>
     {data.tags.length>0&&<details><summary>विषय टैग · वैकल्पिक ({tags.length})</summary><div className="flex flex-wrap gap-4">{data.tags.map(t=><label className="flex min-h-11 items-center gap-2" key={t.id}><input type="checkbox" checked={tags.includes(t.id)} onChange={e=>{setTags(e.target.checked?[...tags,t.id]:tags.filter(x=>x!==t.id));changed()}}/>{t.name_hi}</label>)}</div></details>}
    </section>
    <ArticleClassification categories={data.categories} primary={category} secondary={secondary} level={coverage} locations={locations} onCategories={(primary,others)=>{setCategory(primary);setSecondary(others);changed()}} onCoverage={(level,places)=>{setCoverage(level);setLocations(places);changed()}}/>
    <section className={box}>
     <h2 className="text-xl">४. मुख्य तस्वीर और मीडिया</h2>
     <MediaPicker label="मुख्य तस्वीर · वैकल्पिक" uploadContext={{...context,kind:"cover"}} value={featuredMedia} onChange={asset=>{setFeaturedMedia(asset?.id??null);setFeaturedUrl(asset?.url??"");changed()}}/>
     {featuredUrl&&<img src={featuredUrl} alt={title} className="max-h-72 w-full object-contain"/>}
     <MediaPicker label="वीडियो · वैकल्पिक" video uploadContext={{...context,kind:"video"}} value={video} onChange={asset=>{setVideo(asset?.id??null);setVideoUrl(asset?.url??"");changed()}}/>
     {videoUrl&&<video src={videoUrl} controls preload="metadata" className="w-full max-h-72"/>}
    </section>
    <details className={box}>
     <summary className="cursor-pointer text-xl font-bold">५. खोज और सोशल मीडिया सेटिंग्स</summary>
     <div className="mt-4 grid gap-4">
      {field("खोज शीर्षक",seoTitle,setSeoTitle,200)}
      {field("खोज विवरण",seoDescription,setSeoDescription,500,true)}
      <p className="break-words text-sm">सुझाव · {suggestedTitle} — {suggestedDescription}</p>
      <div className="flex flex-wrap gap-2">
       <Button variant="outline" disabled={!suggestedTitle} onClick={()=>{setSeoTitle(suggestedTitle);setSeoDescription(suggestedDescription);changed()}}>सुझाव भरें</Button>
       {mayPublish&&<Button variant="outline" disabled={seoPending||!title} onClick={async()=>{
        setSeoPending(true);setSeoError("");setSuggestions(null);
        try{setSuggestions(await generateSeo({data:{title,excerpt,body:plain.slice(0,12000)}}))}
        catch{setSeoError("सुझाव नहीं मिले। थोड़ी देर बाद दोबारा प्रयास करें।")}
        finally{setSeoPending(false)}
       }}><Sparkles/>{seoPending?"सुझाव बन रहे हैं…":"एआई सुझाव लें"}</Button>}
      </div>
      {seoError&&<p role="alert">{seoError}</p>}
      {suggestions&&<div className="space-y-2"><h3>{suggestions.title}</h3><p>{suggestions.description}</p><Button onClick={()=>{setSeoTitle(suggestions.title);setSeoDescription(suggestions.description);changed()}}>एआई सुझाव लागू करें</Button></div>}
      <MediaPicker label="सोशल मीडिया की तस्वीर · वैकल्पिक" uploadContext={{...context,kind:"social"}} value={socialMedia} onChange={asset=>{setSocialMedia(asset?.id??null);changed()}}/>
     </div>
    </details>
    <section className={box}>
     <h2 className="text-xl">६. पूर्वावलोकन और प्रकाशन</h2>
     {mayPublish&&<>
      <div className="flex flex-wrap gap-4"><label><input type="checkbox" checked={featured} onChange={e=>{setFeatured(e.target.checked);changed()}}/> विशेष ख़बर</label>
      <label><input type="checkbox" checked={breaking} onChange={e=>{setBreaking(e.target.checked);changed()}}/> ब्रेकिंग ख़बर</label></div>
      <label className="grid min-w-0 gap-2">प्रकाशन समय (स्थानीय)<Input type="datetime-local" value={schedule} onChange={e=>{setSchedule(e.target.value);if(status!=="draft")changed()}}/></label>
      <p className="text-sm text-muted-foreground">निर्धारित ख़बरें तय समय के बाद अगली घंटेवार जाँच में प्रकाशित होती हैं।</p>
      <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={pending||!schedule} onClick={()=>save("scheduled")}>समय तय करें</Button>
      {id&&status!=="archived"&&<Button variant="outline" disabled={pending} onClick={()=>save("archived")}>संग्रह में भेजें</Button>}
      </div>
     </>}
     {id&&<HistoryPanel id={id}/>}
    </section>
    <div className="sticky bottom-0 z-20 space-y-2 border-t-2 border-primary bg-background p-3 shadow-lg">
     {message?<p role={message.includes("सहेज")&&!message.includes("नहीं")?"status":"alert"} className="text-sm">{message}</p>:<p className="text-sm text-muted-foreground" role="status">{pending?"सहेज रहे हैं…":dirty?"बदलाव अभी सहेजे नहीं गए हैं।":number?"ख़बर क्रमांक "+number:"नया मसौदा"}</p>}
     <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={pending} onClick={()=>{if(status==="draft"||window.confirm("ख़बर वापस मसौदे में भेजें?"))void save("draft")}}>मसौदा सहेजें</Button>
      <Button variant="outline" onClick={()=>setPreview(true)}>पूर्वावलोकन</Button>
      {status==="draft"&&<Button variant="outline" disabled={pending} onClick={()=>save("in_review")}>समीक्षा के लिए भेजें</Button>}
      {mayPublish&&<Button disabled={pending} onClick={()=>save("published")}>{status==="published"?"प्रकाशित ख़बर अपडेट करें":"अभी प्रकाशित करें"}</Button>}
     </div>
    </div>
    <Dialog open={preview} onOpenChange={setPreview}><DialogContent aria-describedby={undefined} className="max-h-[90dvh] max-w-3xl overflow-y-auto">
      <DialogTitle className="pr-8 text-3xl">{title||"पूर्वावलोकन"}</DialogTitle>
      <p>{subtitle}</p><p>{excerpt}</p>
      {featuredUrl&&<img src={featuredUrl} alt={title}/>}
      {videoUrl&&<video controls src={videoUrl} className="w-full"/>}
      <ArticleBody blocks={content.content??[]}/>
    </DialogContent></Dialog>
  </div>
}
function HistoryPanel({id}:{id:string}){const [open,setOpen]=useState(false);return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>संस्करण इतिहास</summary>{open&&<History id={id}/>}</details>}
function History({id}:{id:string}){
 const [page,setPage]=useState(0);
 const history=useServerFn(articleHistory);
 const query=useQuery({queryKey:["article-history",id,page],queryFn:()=>history({data:{id,page}}),retry:false});
 if(query.error)return <p>इतिहास उपलब्ध नहीं है।</p>;
 if(!query.data)return <p>संस्करण लोड हो रहे हैं…</p>;
 return <div className="space-y-2 py-3">{!query.data.rows.length&&<p>अभी कोई पुराना संस्करण नहीं है।</p>}
 {query.data.rows.map(row=><details key={row.revision}><summary>{formatDate(row.date)} · {row.title}</summary><p>{row.excerpt}</p><p className="whitespace-pre-wrap">{row.body}</p></details>)}
 {page>0&&<Button onClick={()=>setPage(page-1)}>नए संस्करण</Button>}{query.data.more&&<Button onClick={()=>setPage(page+1)}>पुराने संस्करण</Button>}</div>
}
function bodyText(nodes:JSONContent[]):string{return nodes.map(n=>n.text??bodyText(n.content??[])).join(" ").trim()}
function validateImageIds(nodes: JSONContent[]): string[] {
  return nodes.flatMap((node) => [
    ...(node.type === "image" && typeof node.attrs?.["mediaId"] === "string"
      ? [node.attrs["mediaId"]]
      : []),
    ...validateImageIds(node.content ?? []),
  ]);
}
