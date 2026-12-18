'use client'

import { Images } from 'lucide-react'
import { definePlugin } from 'sanity'
import PhotoManagerTool from './PhotoManagerTool'

export const photoManagerPlugin = definePlugin({
  name: 'photo-manager',
  tools: [
    {
      name: 'photos',
      title: 'Photos',
      icon: Images,
      component: PhotoManagerTool,
    },
  ],
})
